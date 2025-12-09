export interface Message {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: Date;
  isAudioPlaying?: boolean;
  audioBuffer?: AudioBuffer | null;
}

export enum VoiceName {
  Kore = 'Kore',
  Puck = 'Puck',
  Charon = 'Charon',
  Fenrir = 'Fenrir',
  Zephyr = 'Zephyr'
}

export interface ChatState {
  messages: Message[];
  isLoading: boolean;
  isPlaying: boolean;
}
