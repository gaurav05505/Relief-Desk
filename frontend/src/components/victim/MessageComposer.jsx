import React, { useRef } from 'react';
import {
  AudioLines,
  Loader2,
  LocateFixed,
  MessageCircleMore,
  SendHorizontal,
  Square,
  X,
} from 'lucide-react';

const formatDuration = (seconds) => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
};

const MessageComposer = ({
  message,
  onChange,
  onSend,
  isSending = false,
  isRecording = false,
  recordingSeconds = 0,
  onToggleRecording,
  voiceNote = null,
  onDiscardVoiceNote,
  gpsAttached = false,
  onToggleGps,
  selectedIssueLabel = null,
  allowIssueOnlySend = true,
}) => {
  const textareaRef = useRef(null);
  const hasVoice = isRecording || Boolean(voiceNote);
  const canSend =
    !isSending &&
    (message.trim().length > 0 ||
      hasVoice ||
      (allowIssueOnlySend && Boolean(selectedIssueLabel)));

  const handleTextChange = (event) => {
    onChange(event.target.value);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!canSend) return;
    onSend();
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      if (canSend) {
        onSend();
        if (textareaRef.current) {
          textareaRef.current.style.height = 'auto';
        }
      }
    }
  };

  return (
    <section aria-label="Emergency message composer" className="w-full">
      <form
        onSubmit={handleSubmit}
        className="bg-[#181818] rounded-t-[26px] sm:rounded-[26px] px-4 pt-4 pb-[max(18px,env(safe-area-inset-bottom))] sm:pb-4 min-h-[118px] flex flex-col justify-between shadow-[0_-2px_14px_rgba(0,0,0,0.14)]"
      >
        <div>
          {(selectedIssueLabel || gpsAttached || isRecording || voiceNote) && (
            <div className="flex flex-wrap items-center gap-1.5 mb-2">
              {selectedIssueLabel && (
                <span className="inline-flex items-center rounded-full bg-[#242424] px-2.5 py-0.5 text-[10.5px] font-medium text-[#FF8589]">
                  {selectedIssueLabel}
                </span>
              )}
              {gpsAttached && (
                <span className="inline-flex items-center rounded-full bg-[#242424] px-2.5 py-0.5 text-[10.5px] font-medium text-[#C8C8C8]">
                  GPS queued
                </span>
              )}
              {isRecording && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FF8589]/15 px-2.5 py-0.5 text-[10.5px] font-medium text-[#FF8589]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FF8589] animate-pulse" aria-hidden="true" />
                  Recording {formatDuration(recordingSeconds)}
                </span>
              )}
              {!isRecording && voiceNote && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#242424] px-2.5 py-0.5 text-[10.5px] font-medium text-[#FF8589]">
                  <AudioLines className="w-3 h-3" aria-hidden="true" />
                  Voice note {formatDuration(voiceNote.durationSeconds)}
                  {onDiscardVoiceNote && (
                    <button
                      type="button"
                      onClick={onDiscardVoiceNote}
                      aria-label="Remove voice note"
                      className="text-[#8E8E8E] hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              )}
            </div>
          )}

          <div className="flex items-start gap-2.5">
            <MessageCircleMore
              className="w-4 h-4 text-[#7E7E7E] shrink-0 mt-0.5"
              strokeWidth={1.9}
              aria-hidden="true"
            />
            <label htmlFor="victim-help-message" className="sr-only">
              Tell us what you need help with
            </label>
            <textarea
              ref={textareaRef}
              id="victim-help-message"
              rows={2}
              value={message}
              onChange={handleTextChange}
              onKeyDown={handleKeyDown}
              disabled={isSending}
              placeholder="Tell us what you need help with..."
              className="w-full bg-transparent text-[13px] sm:text-sm text-white placeholder:text-[#7E7E7E] resize-none focus:outline-none leading-snug disabled:opacity-60"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-4 pt-2">
          <button
            type="button"
            onClick={onToggleGps}
            disabled={isSending}
            aria-label={gpsAttached ? 'Detach location from message' : 'Attach GPS location'}
            aria-pressed={gpsAttached}
            className={`w-8 h-8 rounded-full flex items-center justify-center transition active:scale-95 disabled:opacity-45 disabled:pointer-events-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589] ${
              gpsAttached ? 'text-[#FF8589]' : 'text-[#D4D4D4] hover:text-white'
            }`}
          >
            <LocateFixed className="w-[18px] h-[18px]" strokeWidth={1.9} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onToggleRecording}
            disabled={isSending}
            aria-label={isRecording ? 'Stop voice recording' : 'Start voice recording'}
            aria-pressed={isRecording}
            className={`h-8 rounded-full flex items-center justify-center gap-1.5 transition active:scale-95 disabled:opacity-45 disabled:pointer-events-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589] ${
              isRecording
                ? 'px-2.5 bg-[#FF8589]/15 text-[#FF8589]'
                : 'w-8 text-[#A8A8A8] hover:text-white'
            }`}
          >
            {isRecording ? (
              <>
                <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                <span className="text-[11px] font-medium">{formatDuration(recordingSeconds)}</span>
              </>
            ) : (
              <AudioLines className="w-[18px] h-[18px]" strokeWidth={1.9} aria-hidden="true" />
            )}
          </button>

          <button
            type="submit"
            disabled={!canSend}
            aria-label={isSending ? 'Sending message' : 'Send emergency message'}
            className="w-[34px] h-[34px] rounded-full bg-[#FF8589] text-white flex items-center justify-center shadow-sm hover:bg-[#ff7277] active:scale-95 disabled:opacity-55 disabled:pointer-events-none transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            {isSending ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <SendHorizontal className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
            )}
          </button>
        </div>
      </form>
    </section>
  );
};

export default MessageComposer;
