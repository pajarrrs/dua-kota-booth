export type BoothMode = 'solo' | 'turn' | 'live';

export type StripLayoutId = 'strip-4' | 'strip-3' | 'grid-2x2' | 'duet-1';

export type PaperToneId = 'kertas-hangat' | 'putih-mat' | 'gelap-kamar' | 'sage-redup';

export type GuideModeId = 'none' | 'center-line' | 'connect-hands' | 'eye-level';

export type NaturalFilterId =
  | 'asli'
  | 'cahaya-pagi'
  | 'kodak-200'
  | 'sore-teduh'
  | 'analog-redup'
  | 'monokrom';

export interface ToneAdjustments {
  exposure: number; // -25..25
  warmth: number; // -25..25
  softness: number; // 0..30
  grain: number; // 0..30
}

export interface CityProfile {
  label: string;
  timeZone: string;
}

export interface CapturedPair {
  index: number;
  leftDataUrl: string | null;
  rightDataUrl: string | null;
}

export interface TurnSessionPayload {
  version: 1;
  layoutId: StripLayoutId;
  paperToneId: PaperToneId;
  filterId: NaturalFilterId;
  seamlessCenter: boolean;
  note: string;
  senderCity: CityProfile;
  senderAdjustments: ToneAdjustments;
  frames: Array<string | null>;
}
