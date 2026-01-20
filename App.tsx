
import React, { useState, useRef, useCallback } from 'react';
import { GoogleGenAI, Modality } from "@google/genai";
import { VoiceSample, GenerationState } from './types';
import { fileToBase64, decodeBase64, decodeAudioData, audioBufferToWav } from './utils';

const App: React.FC = () => {
  const [voiceSample, setVoiceSample] = useState<VoiceSample | null>(null);
  const [text, setText] = useState('');
  const [state, setState] = useState<GenerationState>({
    isGenerating: false,
    progress: 0,
    error: null,
    audioUrl: null
  });

  const trimAudioTo30s = async (file: File): Promise<{ base64: string; mimeType: string }> => {
    const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    
    const sampleRate = audioBuffer.sampleRate;
    const trimDuration = Math.min(audioBuffer.duration, 30);
    const frameCount = Math.floor(trimDuration * sampleRate);
    
    const trimmedBuffer = audioCtx.createBuffer(
      audioBuffer.numberOfChannels,
      frameCount,
      sampleRate
    );

    for (let i = 0; i < audioBuffer.numberOfChannels; i++) {
      const channelData = audioBuffer.getChannelData(i).slice(0, frameCount);
      trimmedBuffer.copyToChannel(channelData, i);
    }

    const wavBlob = audioBufferToWav(trimmedBuffer);
    const base64 = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        resolve(result.split(',')[1]);
      };
      reader.readAsDataURL(wavBlob);
    });

    return { base64, mimeType: 'audio/wav' };
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setState(prev => ({ ...prev, isGenerating: true, error: "Processing sample..." }));
      try {
        const { base64, mimeType } = await trimAudioTo30s(file);
        setVoiceSample({
          name: file.name,
          data: base64,
          mimeType: mimeType
        });
        setState(prev => ({ ...prev, isGenerating: false, error: null }));
      } catch (err) {
        setState(prev => ({ ...prev, isGenerating: false, error: "Error processing audio file. Please try a standard WAV/MP3." }));
      }
    }
  };

  const generateVoice = async (retryCount = 0) => {
    if (!voiceSample || !text.trim()) return;

    setState({ isGenerating: true, progress: 10, error: null, audioUrl: null });

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY || '' });
      
      // Prompt optimization for native audio stability
      const prompt = `Clone the voice from the attached audio exactly. Speak the following text in the same tone, emotional cadence, and pitch as the reference audio sample.
      
      CONTENT:
      "${text}"`;

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash-preview-tts",
        contents: [
          {
            parts: [
              {
                inlineData: {
                  data: voiceSample.data,
                  mimeType: voiceSample.mimeType
                }
              },
              { text: prompt }
            ]
          }
        ],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' } 
            }
          }
        }
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      
      if (!base64Audio) {
        if (retryCount < 1) {
          // Automatic single retry for flaky API behavior
          return generateVoice(retryCount + 1);
        }
        throw new Error("API failed to return audio content. The text might be too complex or the session timed out.");
      }

      setState(prev => ({ ...prev, progress: 80 }));

      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      const decodedData = decodeBase64(base64Audio);
      const audioBuffer = await decodeAudioData(decodedData, audioCtx, 24000, 1);
      
      const wavBlob = audioBufferToWav(audioBuffer);
      const url = URL.createObjectURL(wavBlob);

      setState({
        isGenerating: false,
        progress: 100,
        error: null,
        audioUrl: url
      });

    } catch (err: any) {
      console.error("Gemini TTS Error:", err);
      setState({
        isGenerating: false,
        progress: 0,
        error: err.message?.includes("429") 
          ? "Too many requests. Please wait a minute." 
          : "API Error: " + (err.message || "Something went wrong. Try a shorter text."),
        audioUrl: null
      });
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 md:p-8">
      <div className="max-w-4xl w-full space-y-8">
        <header className="text-center space-y-4">
          <h1 className="text-4xl md:text-6xl font-extrabold tracking-tight">
            AI <span className="gradient-text">VoiceClone</span> Pro
          </h1>
          <p className="text-slate-400 text-lg md:text-xl">
            Realistic Cloning with Gemini 2.5 Native Audio
          </p>
        </header>

        <main className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <section className="glass p-6 rounded-2xl space-y-6">
            <div className="space-y-2">
              <label className="block text-sm font-semibold text-slate-300">1. Voice Sample (Clone Source)</label>
              <div className="relative group">
                <input
                  type="file"
                  accept="audio/*"
                  onChange={handleFileChange}
                  className="hidden"
                  id="voice-upload"
                />
                <label
                  htmlFor="voice-upload"
                  className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-slate-700 rounded-xl cursor-pointer bg-slate-800/50 hover:bg-slate-800 hover:border-sky-500 transition-all"
                >
                  {voiceSample ? (
                    <div className="text-center p-2">
                      <p className="text-sky-400 font-medium truncate max-w-[200px]">{voiceSample.name}</p>
                      <p className="text-xs text-slate-500">Fast 30s sample extracted</p>
                    </div>
                  ) : (
                    <>
                      <svg className="w-8 h-8 text-slate-500 group-hover:text-sky-400 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                      </svg>
                      <span className="text-sm text-slate-400 text-center px-4">Click to upload voice source</span>
                    </>
                  )}
                </label>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-semibold text-slate-300">2. Text to Convert</label>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Write your text here... (Bengali/English supported)"
                className="w-full h-48 bg-slate-900 border border-slate-700 rounded-xl p-4 text-white focus:ring-2 focus:ring-sky-500 focus:border-transparent outline-none resize-none"
                maxLength={9000}
              />
              <div className="flex justify-between text-xs text-slate-500">
                <span className={text.length > 8500 ? 'text-amber-500' : ''}>{text.length} / 9000 characters</span>
                <span>Enhanced stability</span>
              </div>
            </div>

            <button
              onClick={() => generateVoice()}
              disabled={!voiceSample || !text.trim() || state.isGenerating}
              className={`w-full py-4 rounded-xl font-bold text-lg transition-all flex items-center justify-center gap-2 ${
                !voiceSample || !text.trim() || state.isGenerating
                  ? 'bg-slate-700 text-slate-500 cursor-not-allowed'
                  : 'bg-sky-600 hover:bg-sky-500 text-white shadow-lg shadow-sky-900/20 active:scale-[0.98]'
              }`}
            >
              {state.isGenerating ? (
                <>
                  <svg className="animate-spin h-5 w-5 text-white" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  {state.error === "Processing sample..." ? "Trimming Audio..." : "Cloning & Speaking..."}
                </>
              ) : (
                'Generate Cloned Voice'
              )}
            </button>
          </section>

          <section className="glass p-6 rounded-2xl flex flex-col justify-center items-center text-center space-y-6">
            {!state.audioUrl && !state.isGenerating && !state.error && (
              <div className="space-y-4">
                <div className="w-20 h-20 bg-slate-800 rounded-full flex items-center justify-center mx-auto text-slate-600">
                  <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                  </svg>
                </div>
                <h3 className="text-xl font-bold text-slate-300">Output Area</h3>
                <p className="text-slate-500 text-sm">Upload a voice and enter text to see the magic.</p>
              </div>
            )}

            {state.isGenerating && state.error !== "Processing sample..." && (
              <div className="w-full space-y-4">
                <div className="relative pt-1">
                  <div className="flex mb-2 items-center justify-between">
                    <span className="text-xs font-semibold py-1 px-2 uppercase rounded-full text-sky-600 bg-sky-200">Processing</span>
                    <span className="text-xs font-semibold text-sky-600">{state.progress}%</span>
                  </div>
                  <div className="overflow-hidden h-2 rounded bg-sky-900/30">
                    <div style={{ width: `${state.progress}%` }} className="h-full bg-sky-500 transition-all duration-500"></div>
                  </div>
                </div>
                <p className="text-sm text-slate-400 animate-pulse">This may take a moment for long text...</p>
              </div>
            )}

            {state.error && state.error !== "Processing sample..." && (
              <div className="p-4 bg-red-900/20 border border-red-500/50 rounded-xl text-red-400 text-sm w-full">
                <p className="font-bold mb-1">Status Message</p>
                {state.error}
                <button 
                  onClick={() => generateVoice()}
                  className="mt-2 block w-full py-1 bg-red-500/20 hover:bg-red-500/40 rounded transition-colors text-xs"
                >
                  Retry Generation
                </button>
              </div>
            )}

            {state.audioUrl && (
              <div className="w-full space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
                <div className="relative group">
                  <div className="absolute -inset-1 bg-gradient-to-r from-sky-600 to-indigo-600 rounded-2xl blur opacity-25 group-hover:opacity-50 transition duration-1000"></div>
                  <div className="relative bg-slate-900 rounded-2xl p-6 space-y-4 text-left">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-sky-400 uppercase tracking-widest">Clone Ready</span>
                      <a 
                        href={state.audioUrl} 
                        download="voice-clone-output.wav"
                        className="p-2 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition-colors"
                        title="Download WAV"
                      >
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                        </svg>
                      </a>
                    </div>
                    <audio controls src={state.audioUrl} className="w-full" />
                  </div>
                </div>
                <div className="bg-slate-800/50 p-4 rounded-xl text-left border border-slate-700">
                   <p className="text-xs text-slate-400 leading-relaxed">
                     Tip: For best results, ensure your input text includes punctuation like periods and commas to help the AI understand the speaking rhythm.
                   </p>
                </div>
              </div>
            )}
          </section>
        </main>

        <footer className="text-center pt-8 border-t border-slate-800">
          <p className="text-slate-600 text-xs">
            © VoiceClone Pro | Up to 9000 characters | First 30s Reference Audio
          </p>
        </footer>
      </div>
    </div>
  );
};

export default App;
