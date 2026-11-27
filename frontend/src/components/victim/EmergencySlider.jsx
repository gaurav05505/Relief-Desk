import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, RotateCcw } from 'lucide-react';

const TRIGGER_THRESHOLD = 0.82;
const TRACK_PADDING_PX = 6;

const EmergencySlider = ({ isTriggered = false, onTrigger, onReset }) => {
  const trackRef = useRef(null);
  const handleRef = useRef(null);
  const dragStateRef = useRef({
    active: false,
    startX: 0,
    startOffset: 0,
    currentOffset: 0,
    maxTravel: 0,
  });

  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [maxTravel, setMaxTravel] = useState(0);

  useEffect(() => {
    const measure = () => {
      if (!trackRef.current || !handleRef.current) return;
      const trackWidth = trackRef.current.clientWidth;
      const handleWidth = handleRef.current.clientWidth;
      const nextMax = Math.max(0, trackWidth - handleWidth - TRACK_PADDING_PX * 2);
      setMaxTravel(nextMax);
    };

    measure();
    const observer = new ResizeObserver(measure);
    if (trackRef.current) observer.observe(trackRef.current);
    return () => observer.disconnect();
  }, []);

  const handleReset = () => {
    setDragOffset(0);
    onReset?.();
  };

  const currentOffset = isTriggered ? maxTravel : dragOffset;
  const progress = maxTravel > 0 ? Math.min(1, Math.max(0, currentOffset / maxTravel)) : 0;

  const handlePointerDown = (event) => {
    if (isTriggered) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStateRef.current = {
      active: true,
      startX: event.clientX,
      startOffset: dragOffset,
      currentOffset: dragOffset,
      maxTravel,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event) => {
    if (!dragStateRef.current.active || isTriggered) return;
    const delta = event.clientX - dragStateRef.current.startX;
    const clamped = Math.min(
      dragStateRef.current.maxTravel,
      Math.max(0, dragStateRef.current.startOffset + delta),
    );
    dragStateRef.current.currentOffset = clamped;
    setDragOffset(clamped);
  };

  const finishDrag = () => {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    setIsDragging(false);

    const limit = dragStateRef.current.maxTravel;
    const reachedEnd =
      limit > 0 && dragStateRef.current.currentOffset / limit >= TRIGGER_THRESHOLD;

    if (reachedEnd) {
      setDragOffset(limit);
      onTrigger?.();
    } else {
      setDragOffset(0);
    }
  };

  const handleKeyDown = (event) => {
    if (isTriggered) {
      if (event.key === 'Escape' || event.key === 'Home') {
        event.preventDefault();
        handleReset();
      }
      return;
    }

    if (event.key === 'Enter' || event.key === ' ' || event.key === 'End') {
      event.preventDefault();
      setDragOffset(maxTravel);
      onTrigger?.();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      const stepped = Math.min(maxTravel, dragOffset + Math.max(24, maxTravel * 0.25));
      if (maxTravel > 0 && stepped / maxTravel >= TRIGGER_THRESHOLD) {
        setDragOffset(maxTravel);
        onTrigger?.();
      } else {
        setDragOffset(stepped);
      }
    } else if (event.key === 'ArrowLeft' || event.key === 'Escape') {
      event.preventDefault();
      setDragOffset(0);
    }
  };

  return (
    <section aria-labelledby="urgent-emergency-heading" className="w-full px-0.5">
      <h2
        id="urgent-emergency-heading"
        className="text-[15.5px] sm:text-base font-medium text-[#222222] tracking-tight"
      >
        Urgent Emergency?
      </h2>

      <p className="text-[11.5px] sm:text-xs text-[#666666] mt-1 mb-3 leading-[1.35]">
        Can&apos;t type or speak? Slide below to alert nearby help instantly.
      </p>

      <div
        ref={trackRef}
        className="relative w-full h-[58px] rounded-full bg-[#161616] p-[6px] flex items-center select-none overflow-hidden shadow-sm"
      >
        <div
          aria-hidden="true"
          className="absolute inset-y-0 left-0 bg-[#FF8589]/15 rounded-full pointer-events-none"
          style={{
            width: `${Math.max(0, progress * 100)}%`,
            transition: isDragging ? 'none' : 'width 200ms ease-out',
          }}
        />

        <span
          className={`w-full text-center text-[11.5px] sm:text-xs font-normal truncate pointer-events-none ${
            isTriggered
              ? 'pl-4 pr-[58px] text-[#E5E5E5]'
              : 'pl-[54px] pr-3 text-[#8E8E8E]'
          }`}
          style={{
            opacity: isTriggered ? 1 : Math.max(0.15, 1 - progress * 1.15),
            transition: isDragging ? 'none' : 'opacity 150ms ease-out',
          }}
        >
          {isTriggered
            ? 'Emergency alert staged'
            : 'GPS Shared • Nearby volunteers notified'}
        </span>

        <button
          ref={handleRef}
          type="button"
          role="slider"
          aria-label="Slide to trigger urgent emergency alert"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onKeyDown={handleKeyDown}
          style={{
            transform: `translateX(${currentOffset}px)`,
            transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className={`absolute left-[6px] w-[46px] h-[46px] rounded-full bg-[#FF8589] text-white flex items-center justify-center shadow-sm touch-none z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
            isTriggered ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          {isTriggered ? (
            <Check className="w-5 h-5" strokeWidth={2.4} aria-hidden="true" />
          ) : (
            <ChevronRight className="w-5 h-5" strokeWidth={2.5} aria-hidden="true" />
          )}
        </button>
      </div>

      {isTriggered && (
        <div
          role="status"
          aria-live="polite"
          className="mt-2.5 flex items-center justify-between gap-3 rounded-2xl bg-[#161616] px-3.5 py-2 text-xs text-[#C8C8C8]"
        >
          <span>Emergency alert staged (placeholder — no live request sent).</span>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 shrink-0 rounded-full bg-[#242424] px-2.5 py-1 text-[11px] font-medium text-[#FF8589] hover:bg-[#2d2d2d] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            Reset
          </button>
        </div>
      )}
    </section>
  );
};

export default EmergencySlider;
