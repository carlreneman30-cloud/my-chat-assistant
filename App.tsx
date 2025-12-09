import React, { useState, useRef, useEffect, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { streamChatResponse, generateSpeech } from './services/gemini';
import { getAudioContext, decodeAudioData, concatenateAudioBuffers } from './utils/audio';
import InputArea from './components/InputArea';
import MessageBubble from './components/MessageBubble';
import { Message, VoiceName } from './types';

const App: React.FC = () => {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome',
      role: 'model',
      text: "Hi there! I'm VoxPal. I'm here to chat, listen, and be a friend. What's on your mind?",
      timestamp: new Date(),
    }
  ]);
  const [isLoading, setIsLoading] = useState(false);
  const [currentPlayingId, setCurrentPlayingId] = useState<string | null>(null);
  const [voice] = useState<VoiceName>(VoiceName.Kore); // Default voice

  // Refs for audio playback management
  const audioContextRef = useRef<AudioContext | null>(null);
  const scheduledSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const nextStartTimeRef = useRef<number>(0);
  const isGeneratingRef = useRef<boolean>(false);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopCurrentAudio();
    };
  }, []);

  // Monitor playback to update UI state
  useEffect(() => {
    if (!currentPlayingId) return;

    const checkPlaybackStatus = () => {
      const ctx = getAudioContext();
      // If we are not generating text/audio anymore, and the current time is past the scheduled end time
      if (!isGeneratingRef.current && ctx.currentTime > nextStartTimeRef.current + 0.1) {
        setCurrentPlayingId(null);
      }
    };

    const intervalId = setInterval(checkPlaybackStatus, 200);
    return () => clearInterval(intervalId);
  }, [currentPlayingId]);

  const stopCurrentAudio = useCallback(() => {
    // Stop all scheduled sources
    scheduledSourcesRef.current.forEach(source => {
      try {
        source.stop();
      } catch (e) {
        // Ignore errors if already stopped
      }
    });
    scheduledSourcesRef.current = [];
    nextStartTimeRef.current = 0;
    setCurrentPlayingId(null);
  }, []);

  const playAudioForMessage = useCallback(async (message: Message) => {
    // If already playing this message, stop it
    if (currentPlayingId === message.id) {
      stopCurrentAudio();
      return;
    }

    // Stop any other currently playing audio
    stopCurrentAudio();

    const ctx = getAudioContext();
    audioContextRef.current = ctx;

    // If we have the full audio buffer (from previous generation or replay), use it
    if (message.audioBuffer) {
      const source = ctx.createBufferSource();
      source.buffer = message.audioBuffer;
      source.connect(ctx.destination);
      
      source.onended = () => {
        setCurrentPlayingId(null);
      };

      scheduledSourcesRef.current.push(source);
      setCurrentPlayingId(message.id);
      source.start();
      return;
    }

    // Fallback: If no buffer exists (e.g. old message), generate it
    if (message.role === 'model') {
       setIsLoading(true);
       try {
         const base64Audio = await generateSpeech(message.text, voice);
         if (base64Audio) {
           const buffer = await decodeAudioData(base64Audio, ctx);
           
           setMessages(prev => prev.map(m => m.id === message.id ? {...m, audioBuffer: buffer} : m));
           
           const source = ctx.createBufferSource();
           source.buffer = buffer;
           source.connect(ctx.destination);
           source.onended = () => {
              setCurrentPlayingId(null);
           };
           scheduledSourcesRef.current.push(source);
           setCurrentPlayingId(message.id);
           source.start();
         }
       } catch (e) {
         console.error("Failed to generate speech for replay", e);
       }
       setIsLoading(false);
    }
  }, [currentPlayingId, stopCurrentAudio, voice]);

  const handleSendMessage = async (text: string) => {
    // 1. Add User Message
    const userMsg: Message = {
      id: uuidv4(),
      role: 'user',
      text: text,
      timestamp: new Date()
    };

    setMessages(prev => [...prev, userMsg]);
    setIsLoading(true);
    stopCurrentAudio(); 

    // Initialize Audio Context for this new response
    const ctx = getAudioContext();
    audioContextRef.current = ctx;
    // Start scheduling a little bit in the future to avoid cut-offs if immediate
    nextStartTimeRef.current = ctx.currentTime + 0.1; 
    isGeneratingRef.current = true;

    try {
      // 2. Prepare for Streaming Response
      const history = messages.map(m => ({
        role: m.role,
        parts: [{ text: m.text }]
      }));

      const botMsgId = uuidv4();
      const botMsg: Message = {
        id: botMsgId,
        role: 'model',
        text: '', // Start empty
        timestamp: new Date()
      };
      setMessages(prev => [...prev, botMsg]);
      setCurrentPlayingId(botMsgId);

      // 3. Start Stream
      const streamResult = await streamChatResponse(history, text);
      
      let fullResponseText = "";
      let speechBuffer = ""; 
      const allAudioBuffers: AudioBuffer[] = [];
      
      // Promise chain to ensure audio segments play in order, even if generated out of order
      let playbackChain = Promise.resolve();

      // Helper to trigger generation immediately but schedule playback sequentially
      const queueAudioSegment = (textToSpeak: string) => {
          if (!textToSpeak.trim()) return;

          // 1. Start generation IMMEDIATELY (Parallel)
          // We do not await this here, we let the network request fly
          const generationPromise = (async () => {
              try {
                  const base64Audio = await generateSpeech(textToSpeak, voice);
                  if (!base64Audio) return null;
                  return await decodeAudioData(base64Audio, ctx);
              } catch (e) {
                  console.error("TTS chunk failed", e);
                  return null;
              }
          })();

          // 2. Schedule playback SEQUENTIALLY
          // We chain onto the playbackQueue so this segment waits for previous ones to be scheduled
          playbackChain = playbackChain.then(async () => {
              const buffer = await generationPromise;
              if (buffer) {
                  allAudioBuffers.push(buffer);
                  
                  const source = ctx.createBufferSource();
                  source.buffer = buffer;
                  source.connect(ctx.destination);
                  
                  // Play immediately after the previous one finishes
                  // Math.max ensures we don't try to schedule in the past if we lagged
                  const startTime = Math.max(ctx.currentTime, nextStartTimeRef.current);
                  source.start(startTime);
                  
                  // Advance the cursor
                  nextStartTimeRef.current = startTime + buffer.duration;
                  scheduledSourcesRef.current.push(source);
              }
          });
      };

      for await (const chunk of streamResult) {
        const chunkText = chunk.text;
        if (chunkText) {
            setIsLoading(false);
            
            fullResponseText += chunkText;
            speechBuffer += chunkText;

            // Update UI
            setMessages(prev => prev.map(m => m.id === botMsgId ? { ...m, text: fullResponseText } : m));

            // Check for sentence boundaries
            // Look for punctuation followed by whitespace OR just punctuation if we have enough buffer
            // Using a loop to capture multiple sentences if a large chunk arrives
            let match;
            // Regex: Match text ending in [.?!] followed by whitespace or newline
            // We use [\s\n] to capture the break, but we don't send the break to TTS if possible to keep it clean
            while ((match = speechBuffer.match(/^(.+?[.?!]+)([\s\n]+)/))) {
                const sentence = match[1]; // "Hello world."
                const separator = match[2]; // " "
                
                // Remove processed part
                speechBuffer = speechBuffer.substring(match[0].length);
                
                // Queue it up
                queueAudioSegment(sentence);
            }
        }
      }

      // Process remaining buffer (flush any incomplete text as the final segment)
      if (speechBuffer.trim()) {
          queueAudioSegment(speechBuffer);
      }
      
      // Wait for all scheduling to finish
      await playbackChain;
      isGeneratingRef.current = false;
      
      // 4. Finalize: Combine buffers for future replays
      const combinedBuffer = concatenateAudioBuffers(allAudioBuffers, ctx);
      
      setMessages(prev => prev.map(m => 
        m.id === botMsgId 
          ? { ...m, text: fullResponseText, audioBuffer: combinedBuffer } 
          : m
      ));

    } catch (error) {
      console.error("Interaction failed", error);
      setIsLoading(false);
      isGeneratingRef.current = false;
      setCurrentPlayingId(null);
      const errorMsg: Message = {
        id: uuidv4(),
        role: 'model',
        text: "I'm having a little trouble connecting right now.",
        timestamp: new Date()
      };
      setMessages(prev => [...prev, errorMsg]);
    }
  };

  return (
    <div className="flex flex-col h-screen bg-slate-900 text-slate-200 font-sans selection:bg-indigo-500/30">
      
      {/* Header */}
      <header className="flex-none p-4 border-b border-slate-800 bg-slate-900/80 backdrop-blur-md z-10">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>
            </div>
            <div>
              <h1 className="font-bold text-lg text-white leading-tight">VoxPal</h1>
              <p className="text-xs text-slate-400">Your AI Voice Companion</p>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <div className={`h-2 w-2 rounded-full ${isLoading ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`}></div>
            <span className="text-xs font-medium text-slate-500">{isLoading ? 'Thinking...' : 'Online'}</span>
          </div>
        </div>
      </header>

      {/* Chat Area */}
      <main className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6 scrollbar-hide">
        <div className="max-w-3xl mx-auto flex flex-col justify-end min-h-full pb-4">
          <div className="space-y-2">
            {messages.map((msg) => (
              <MessageBubble 
                key={msg.id} 
                message={msg} 
                onPlay={playAudioForMessage}
                isPlaying={!!currentPlayingId}
                isCurrentPlaying={currentPlayingId === msg.id}
              />
            ))}
            {isLoading && (
              <div className="flex justify-start animate-pulse">
                <div className="bg-slate-800/50 px-4 py-3 rounded-2xl rounded-bl-none border border-slate-800 flex items-center gap-1">
                   <div className="w-2 h-2 bg-slate-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                   <div className="w-2 h-2 bg-slate-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                   <div className="w-2 h-2 bg-slate-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>
      </main>

      {/* Input Area */}
      <InputArea onSendMessage={handleSendMessage} isLoading={isLoading} />
      
    </div>
  );
};

export default App;