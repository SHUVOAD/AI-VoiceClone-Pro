
export interface VoiceSample {
  name: string;
  data: string; // base64
  mimeType: string;
}

export interface GenerationState {
  isGenerating: boolean;
  progress: number;
  error: string | null;
  audioUrl: string | null;
}
