import React from 'react';
import { Message } from '../types';

interface MessageBubbleProps {
  message: Message;
  onPlay: (message: Message) => void;
  isPlaying: boolean; // Globally implies something is playing, but we check message specific state too
  isCurrentPlaying: boolean;
}

const MessageBubble: React.FC<MessageBubbleProps> = ({ message, onPlay, isPlaying, isCurrentPlaying }) => {
  const isUser = message.role === 'user';

  return (
    <div className={`flex w-full mb-6 ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div className={`flex flex-col max-w-[85%] sm:max-w-[75%] ${isUser ? 'items-end' : 'items-start'}`}>
        <div
          className={`px-5 py-3 rounded-2xl text-sm sm:text-base shadow-lg ${
            isUser
              ? 'bg-indigo-600 text-white rounded-br-none'
              : 'bg-slate-800 text-slate-200 rounded-bl-none border border-slate-700'
          }`}
        >
          {message.text}
        </div>
        
        {!isUser && (
           <div className="flex items-center mt-2 space-x-2">
             <button
               onClick={() => onPlay(message)}
               className={`text-xs flex items-center gap-1.5 px-3 py-1.5 rounded-full transition-colors border ${
                 isCurrentPlaying
                   ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30'
                   : 'bg-slate-800 text-slate-400 border-slate-700 hover:border-slate-600 hover:text-slate-300'
               }`}
             >
               {isCurrentPlaying ? (
                 <>
                   <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-500"></span>
                    </span>
                   Playing
                 </>
               ) : (
                 <>
                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                    Replay
                 </>
               )}
             </button>
           </div>
        )}
      </div>
    </div>
  );
};

export default MessageBubble;
