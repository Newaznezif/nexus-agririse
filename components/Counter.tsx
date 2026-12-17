"use client";
import { useEffect, useRef } from "react";
import { useInView, motion, useMotionValue, useTransform, animate, useReducedMotion } from "framer-motion";

export function Counter({ value }: { value: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const isInView = useInView(ref, { once: true, margin: "-50px" });

  // Extract digits and surrounding text
  const numberMatch = value.match(/(\d+)/);
  const target = numberMatch ? parseInt(numberMatch[0]) : 0;
  const prefix = value.split(/\d+/)[0] || '';
  const suffix = value.split(/\d+/)[1] || '';
  const shouldReduceMotion = useReducedMotion();

  const count = useMotionValue(target);
  const rounded = useTransform(count, (latest) => Math.round(latest));

  useEffect(() => {
    if (isInView && !shouldReduceMotion) {
      const controls = animate(count, target, { 
        duration: 2, 
        ease: "easeOut" 
      });
      return controls.stop;
    }
  }, [isInView, target, count, shouldReduceMotion]);

  return (
    <span ref={ref}>
      {prefix}
      <motion.span>{rounded}</motion.span>
      {suffix}
    </span>
  );
}
