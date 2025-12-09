import { GoogleGenAI, Modality } from "@google/genai";
import { VoiceName } from "../types";

const API_KEY = process.env.API_KEY || '';

// Initialize the GenAI client
const ai = new GoogleGenAI({ apiKey: API_KEY });

/**
 * Generates a text response for the conversation.
 */
export const generateChatResponse = async (
  history: { role: string; parts: { text: string }[] }[],
  userMessage: string
): Promise<string> => {
  try {
    const model = "gemini-2.5-flash";
    const chat = ai.chats.create({
      model: model,
      history: history,
      config: {
        systemInstruction: "You are a warm, witty, and helpful best friend. Keep your responses conversational, slightly brief (ideal for spoken conversation), and engaging. Avoid long lists or markdown formatting if possible, as it will be read aloud.",
      }
    });

    const result = await chat.sendMessage({ message: userMessage });
    return result.text || "I'm not sure what to say to that.";
  } catch (error) {
    console.error("Error generating chat response:", error);
    throw error;
  }
};

/**
 * Streams a text response for the conversation.
 */
export const streamChatResponse = async (
  history: { role: string; parts: { text: string }[] }[],
  userMessage: string
) => {
  try {
    const model = "gemini-2.5-flash";
    const chat = ai.chats.create({
      model: model,
      history: history,
      config: {
        systemInstruction: "You are a warm, witty, and helpful best friend. Keep your responses conversational, slightly brief (ideal for spoken conversation), and engaging. Avoid long lists or markdown formatting if possible, as it will be read aloud.",
      }
    });

    const result = await chat.sendMessageStream({ message: userMessage });
    return result;
  } catch (error) {
    console.error("Error streaming chat response:", error);
    throw error;
  }
};

/**
 * Generates speech audio from text using Gemini TTS.
 */
export const generateSpeech = async (
  text: string,
  voice: VoiceName = VoiceName.Kore
): Promise<string | null> => {
  try {
    const model = "gemini-2.5-flash-preview-tts";
    
    // Using generateContent for TTS as per documentation
    const response = await ai.models.generateContent({
      model: model,
      contents: [{ parts: [{ text: text }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice },
          },
        },
      },
    });

    const audioData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    return audioData || null;
  } catch (error) {
    console.error("Error generating speech:", error);
    // Fallback or silence handled by caller
    return null;
  }
};