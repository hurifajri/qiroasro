'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useEffect } from 'react';

import { cn } from '@/lib/utils';

import { useQuizStore } from '../providers/quiz';

export function PointAnimation() {
  const queue = useQuizStore((s) => s.challengePointAnimations);
  const shiftPointAnimation = useQuizStore(
    (s) => s.shiftChallengePointAnimation,
  );

  // Auto-cleanup after animation duration
  useEffect(() => {
    if (queue.length === 0) return;

    const timer = setTimeout(shiftPointAnimation, 700);
    return () => clearTimeout(timer);
  }, [queue.length, shiftPointAnimation]);

  if (queue.length === 0) return null;

  return (
    <AnimatePresence mode="popLayout">
      {queue.slice(0, 5).map((item, index) => (
        <m.div
          key={item.id}
          className={cn(
            'pointer-events-none fixed z-50 text-3xl font-bold',
            item.value > 0 ? 'text-green-500' : 'text-red-500',
          )}
          style={{
            top: '45%',
            left: `calc(50% + ${(index - 2) * 50}px)`,
          }}
          initial={{ opacity: 1, scale: 1.5, y: 0 }}
          animate={{
            opacity: 0,
            scale: 0.8,
            y: -80,
          }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6, ease: 'easeOut' }}
        >
          {item.value > 0 ? `+${item.value}` : item.value}
        </m.div>
      ))}
    </AnimatePresence>
  );
}
