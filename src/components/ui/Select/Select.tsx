import type { SelectHTMLAttributes } from "react";
import { inputClass } from "../inputClass";

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  /** Classes for the wrapper: width and spacing go here. */
  className?: string;
}

/**
 * A dropdown that matches the text inputs. The browser's own arrow is
 * replaced, so it sits with room to spare and looks the same everywhere.
 */
export function Select({ className = "", children, ...props }: SelectProps) {
  return (
    <div className={`relative ${className}`}>
      <select
        {...props}
        className={`${inputClass} cursor-pointer appearance-none truncate pr-9`}
      >
        {children}
      </select>
      <svg
        viewBox="0 0 16 16"
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted"
      >
        <path
          d="M4 6l4 4 4-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
