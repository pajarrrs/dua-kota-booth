import { describe, expect, it } from 'vitest';
import {
  decodeVarInt,
  encodeConnectPacket,
  encodePublishPacket,
  encodeSubscribePacket,
  encodeVarInt,
  MqttPacketReader,
} from '../src/services/mqttWssClient';

describe('MQTT over WSS codec', () => {
  it('encodes and decodes multi-byte MQTT remaining lengths', () => {
    for (const val of [0, 42, 127, 128, 16383, 16384, 75000]) {
      const encoded = encodeVarInt(val);
      const decoded = decodeVarInt(new Uint8Array(encoded), 0);
      expect(decoded?.value).toBe(val);
    }
  });

  it('encodes CONNECT and SUBSCRIBE frames cleanly', () => {
    const conn = encodeConnectPacket('duakota-abc123');
    expect(conn[0]).toBe(0x10);

    const sub = encodeSubscribePacket(1, 'duakota/v2/room/TEST');
    expect(sub[0]).toBe(0x82);
  });

  it('decodes fragmented and concatenated PUBLISH frames accurately', () => {
    const largePayload = JSON.stringify({
      type: 'sync-frame',
      frameIndex: 0,
      dataUrl: 'A'.repeat(20000),
    });
    const pub1 = encodePublishPacket('duakota/v2/room/KITA', largePayload);
    const pub2 = encodePublishPacket('duakota/v2/room/KITA', '{"type":"bye"}');

    const combined = new Uint8Array(pub1.length + pub2.length);
    combined.set(pub1, 0);
    combined.set(pub2, pub1.length);

    const reader = new MqttPacketReader();
    // Feed in fragmented chunks
    const out1 = reader.push(combined.subarray(0, 512));
    const out2 = reader.push(combined.subarray(512, 10000));
    const out3 = reader.push(combined.subarray(10000));

    const all = [...out1, ...out2, ...out3];
    expect(all).toHaveLength(2);
    expect(all[0].topic).toBe('duakota/v2/room/KITA');
    expect(all[0].payload).toBe(largePayload);
    expect(all[1].payload).toBe('{"type":"bye"}');
  });
});
