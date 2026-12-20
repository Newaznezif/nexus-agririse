"use client";
import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MessageCircle, X, Send, Bot, User, Sparkles } from 'lucide-react';

interface Message {
  id: string;
  text: string;
  sender: 'bot' | 'user';
}

export const ChatAssistant = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      text: "Hello! I am NEXUS ASSISTANT. How can I help you with African Agribusiness intelligence today?",
      sender: 'bot',
    }
  ]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nextMessageId = useRef(1);

  // Show on scroll
  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 400) {
        setIsVisible(true);
      } else if (!isOpen) {
        setIsVisible(false);
      }
    };

    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, [isOpen]);

  // Auto scroll to bottom
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOpen]);

  const handleSend = () => {
    if (!input.trim()) return;

    const userMsg: Message = {
      id: String(++nextMessageId.current),
      text: input,
      sender: 'user',
    };

    setMessages(prev => [...prev, userMsg]);
    setInput('');

    const botMsg: Message = {
      id: String(++nextMessageId.current),
      text: getBotResponse(input),
      sender: 'bot',
    };
    setMessages(prev => [...prev, botMsg]);
  };

  const getBotResponse = (query: string) => {
    const q = query.toLowerCase();
    if (/pricing|subscription|plan|cost/.test(q))
      return "Visit Pricing to see the available plans and contact options.";
    if (/market|price|commodity|coffee|trade|forecast/.test(q))
      return "Open Market intelligence in the workspace to inspect published Ethiopian price observations, their dates and sources. Availability depends on the publisher.";
    if (/climate|drought|rain|weather/.test(q))
      return "Open Climate monitor to select a location and inspect the source, observation dates and coverage of each indicator.";
    if (/map|satellite|vegetation|ndvi/.test(q))
      return "Open Geospatial layers to explore available map layers and inspect their source and scene dates.";
    if (/report|export|insight/.test(q))
      return "Open AI insights to review stored analyses and build a sourced evidence report. Some actions require sign-in.";
    if (/contact|support|email/.test(q))
      return "Use the Contact page to open an email draft to the team.";
    return "Use the workspace navigation to explore climate, market and geographic data. Demo mode provides example workspace data without an account.";
  };

  return (
    <>
      {/* Floating Toggle Button */}
      <AnimatePresence>
        {isVisible && (
          <motion.button
            aria-label={isOpen ? "Close help guide" : "Open help guide"}
            aria-expanded={isOpen}
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => setIsOpen(!isOpen)}
            className="fixed bottom-4 right-4 z-[35] h-12 w-12 bg-emerald-600 text-white rounded-full shadow-lg flex items-center justify-center border-2 border-white dark:border-zinc-900 overflow-hidden group sm:bottom-6 sm:right-6"
          >
            <div className="absolute inset-0 bg-gradient-to-tr from-emerald-600 to-teal-400 group-hover:rotate-12 transition-transform duration-500" />
            {isOpen ? <X className="relative z-10 w-8 h-8" /> : <Bot className="relative z-10 w-8 h-8" />}
          </motion.button>
        )}
      </AnimatePresence>

      {/* Chat Window */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ y: 100, opacity: 0, scale: 0.9 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 100, opacity: 0, scale: 0.9 }}
            className="fixed bottom-20 right-4 z-[35] w-[calc(100vw-2rem)] max-w-[400px] h-[min(500px,calc(100dvh-6rem))] bg-white dark:bg-zinc-900 rounded-2xl shadow-xl border border-gray-100 dark:border-zinc-800 flex flex-col overflow-hidden sm:right-6"
          >
            {/* Header */}
            <div className="bg-emerald-600 p-6 flex items-center justify-between">
              <div className="flex items-center gap-3 text-white">
                <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center backdrop-blur-md border border-white/20">
                  <Bot size={22} className="text-white" />
                </div>
                <div>
                  <h3 className="font-black text-sm uppercase tracking-widest">NEXUS ASSISTANT</h3>
                  <p className="text-xs text-emerald-100">Guided help</p>
                </div>
              </div>
              <button type="button" aria-label="Close help guide" onClick={() => setIsOpen(false)} className="text-white/80 hover:text-white transition-colors">
                <X size={20} />
              </button>
            </div>

            {/* Messages Area */}
            <div 
              ref={scrollRef}
              className="flex-1 overflow-y-auto p-6 space-y-4 bg-gray-50/50 dark:bg-black/20"
            >
              {messages.map((msg) => (
                <div 
                  key={msg.id} 
                  className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div className={`max-w-[80%] p-4 rounded-2xl text-sm ${
                    msg.sender === 'user' 
                      ? 'bg-emerald-600 text-white rounded-tr-none shadow-lg' 
                      : 'bg-white dark:bg-zinc-800 text-gray-800 dark:text-gray-200 rounded-tl-none border border-gray-100 dark:border-zinc-700 shadow-sm'
                  }`}>
                    {msg.text}
                  </div>
                </div>
              ))}
            </div>

            {/* Input Area */}
            <div className="p-4 bg-white dark:bg-zinc-900 border-t border-gray-100 dark:border-zinc-800">
              <div className="relative flex items-center">
                <input 
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && handleSend()}
                  placeholder="Ask about the workspace..."
                  className="w-full bg-gray-100 dark:bg-zinc-800 rounded-xl px-4 py-3 pr-12 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-sm"
                />
                <button 
                  type="button"
                  aria-label="Send question"
                  onClick={handleSend}
                  className="absolute right-2 p-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors shadow-lg"
                >
                  <Send size={16} />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
