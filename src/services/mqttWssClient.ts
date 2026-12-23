const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function encodeVarInt(value: number): number[] {
  const bytes: number[] = [];
  let x = value;
  do {
    let byte = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) {
      byte |= 0x80;
    }
    bytes.push(byte);
  } while (x > 0);
  return bytes;
}

export function decodeVarInt(
  buffer: Uint8Array,
  offset: number
): { value: number; bytesRead: number } | null {
  let multiplier = 1;
  let value = 0;
  let bytesRead = 0;

  while (offset + bytesRead < buffer.length) {
    const encodedByte = buffer[offset + bytesRead];
    bytesRead += 1;
    value += (encodedByte & 0x7f) * multiplier;
    if ((encodedByte & 0x80) === 0) {
      return { value, bytesRead };
    }
    multiplier *= 128;
    if (bytesRead >= 4) {
      throw new Error('Malformed MQTT remaining length');
    }
  }

  return null;
}

function encodeUtf8Field(str: string): Uint8Array {
  const body = encoder.encode(str);
  const out = new Uint8Array(2 + body.length);
  out[0] = (body.length >> 8) & 0xff;
  out[1] = body.length & 0xff;
  out.set(body, 2);
  return out;
}

function buildPacket(firstByte: number, payloadParts: Uint8Array[]): Uint8Array {
  const remainingLength = payloadParts.reduce((acc, part) => acc + part.length, 0);
  const lengthBytes = encodeVarInt(remainingLength);
  const packet = new Uint8Array(1 + lengthBytes.length + remainingLength);

  packet[0] = firstByte;
  packet.set(lengthBytes, 1);

  let cursor = 1 + lengthBytes.length;
  for (const part of payloadParts) {
    packet.set(part, cursor);
    cursor += part.length;
  }

  return packet;
}

export function encodeConnectPacket(clientId: string, keepAliveSeconds = 25): Uint8Array {
  const protocolName = encodeUtf8Field('MQTT');
  const protocolMeta = new Uint8Array([
    0x04, // MQTT 3.1.1
    0x02, // Clean session
    (keepAliveSeconds >> 8) & 0xff,
    keepAliveSeconds & 0xff,
  ]);
  const clientField = encodeUtf8Field(clientId);
  return buildPacket(0x10, [protocolName, protocolMeta, clientField]);
}

export function encodeSubscribePacket(packetId: number, topicFilter: string): Uint8Array {
  const idBytes = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const filterField = encodeUtf8Field(topicFilter);
  const qosByte = new Uint8Array([0x00]);
  return buildPacket(0x82, [idBytes, filterField, qosByte]);
}

export function encodePublishPacket(topic: string, message: string): Uint8Array {
  const topicField = encodeUtf8Field(topic);
  const body = encoder.encode(message);
  return buildPacket(0x30, [topicField, body]);
}

export interface DecodedMqttPacket {
  type: number;
  topic?: string;
  payload?: string;
  returnCode?: number;
}

export class MqttPacketReader {
  private buffer: Uint8Array<ArrayBufferLike> = new Uint8Array(0);

  push(chunk: Uint8Array): DecodedMqttPacket[] {
    if (chunk.length === 0) return [];
    const next = new Uint8Array(this.buffer.length + chunk.length);
    next.set(this.buffer, 0);
    next.set(chunk, this.buffer.length);
    this.buffer = next;

    const packets: DecodedMqttPacket[] = [];

    while (this.buffer.length >= 2) {
      const headerByte = this.buffer[0];
      const lenInfo = decodeVarInt(this.buffer, 1);
      if (!lenInfo) break;

      const totalLength = 1 + lenInfo.bytesRead + lenInfo.value;
      if (this.buffer.length < totalLength) break;

      const bodyStart = 1 + lenInfo.bytesRead;
      const body = this.buffer.subarray(bodyStart, totalLength);
      this.buffer = this.buffer.subarray(totalLength);

      const packetType = headerByte >> 4;
      if (packetType === 2 && body.length >= 2) {
        packets.push({ type: 2, returnCode: body[1] });
      } else if (packetType === 3 && body.length >= 2) {
        const qos = (headerByte >> 1) & 0x03;
        const topicLen = (body[0] << 8) | body[1];
        const topicStart = 2;
        const topicEnd = topicStart + topicLen;
        const topic = decoder.decode(body.subarray(topicStart, topicEnd));
        const payloadStart = topicEnd + (qos > 0 ? 2 : 0);
        const payload = decoder.decode(body.subarray(payloadStart));
        packets.push({ type: 3, topic, payload });
      } else {
        packets.push({ type: packetType });
      }
    }

    return packets;
  }
}

export interface MqttWssOptions {
  urls: string[];
  clientId: string;
  topic: string;
  connectTimeoutMs?: number;
  onReady: () => void;
  onMessage: (topic: string, payload: string) => void;
  onError: (reason: string) => void;
}

export class MqttWssClient {
  private ws: WebSocket | null = null;
  private reader = new MqttPacketReader();
  private pingTimer: number | null = null;
  private closed = false;
  private options: MqttWssOptions;

  constructor(options: MqttWssOptions) {
    this.options = options;
  }

  connect() {
    this.closed = false;
    this.tryNextUrl(0);
  }

  private tryNextUrl(urlIndex: number) {
    if (this.closed) return;
    if (urlIndex >= this.options.urls.length) {
      this.options.onError('Tidak dapat terhubung ke relay ruang live.');
      return;
    }

    const url = this.options.urls[urlIndex];
    let settled = false;
    let readyFired = false;
    this.reader = new MqttPacketReader();

    let ws: WebSocket;
    try {
      ws = new WebSocket(url, 'mqtt');
    } catch {
      this.tryNextUrl(urlIndex + 1);
      return;
    }

    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    const timeoutMs = this.options.connectTimeoutMs ?? 5500;
    const timeoutId = window.setTimeout(() => {
      if (!settled && !this.closed) {
        settled = true;
        ws.close();
        this.tryNextUrl(urlIndex + 1);
      }
    }, timeoutMs);

    ws.onopen = () => {
      if (this.closed) {
        ws.close();
        return;
      }
      ws.send(encodeConnectPacket(this.options.clientId));
    };

    ws.onmessage = (event) => {
      if (this.closed) return;
      if (!(event.data instanceof ArrayBuffer)) return;

      const packets = this.reader.push(new Uint8Array(event.data));
      for (const packet of packets) {
        if (packet.type === 2) {
          // CONNACK
          if (packet.returnCode !== 0) {
            settled = true;
            window.clearTimeout(timeoutId);
            ws.close();
            this.tryNextUrl(urlIndex + 1);
            return;
          }
          ws.send(encodeSubscribePacket(1, this.options.topic));
        } else if (packet.type === 9) {
          // SUBACK
          if (!readyFired) {
            readyFired = true;
            settled = true;
            window.clearTimeout(timeoutId);
            this.startHeartbeat(ws);
            this.options.onReady();
          }
        } else if (packet.type === 3 && packet.topic && packet.payload !== undefined) {
          this.options.onMessage(packet.topic, packet.payload);
        }
      }
    };

    ws.onerror = () => {
      if (!settled && !this.closed) {
        settled = true;
        window.clearTimeout(timeoutId);
        ws.close();
        this.tryNextUrl(urlIndex + 1);
      }
    };

    ws.onclose = () => {
      window.clearTimeout(timeoutId);
      this.stopHeartbeat();
      if (!settled && !this.closed) {
        settled = true;
        this.tryNextUrl(urlIndex + 1);
      } else if (readyFired && !this.closed) {
        this.options.onError('Koneksi ruang live terputus.');
      }
    };
  }

  publish(topic: string, payload: string) {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(encodePublishPacket(topic, payload));
  }

  close() {
    this.closed = true;
    this.stopHeartbeat();
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(new Uint8Array([0xe0, 0x00]));
        } catch {
          // Ignore send errors on closing
        }
      }
      this.ws.close();
      this.ws = null;
    }
  }

  private startHeartbeat(ws: WebSocket) {
    this.stopHeartbeat();
    this.pingTimer = window.setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(new Uint8Array([0xc0, 0x00]));
      }
    }, 18000);
  }

  private stopHeartbeat() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}
