import type { Ref } from "react";
import { Button as RACButton, type ButtonProps as RACProps } from "react-aria-components";
import "./Button.css";

type Props = Omit<RACProps, "className"> & {
  variant?: "primary" | "secondary" | "quiet" | "danger";
  size?: "md" | "sm";
  ref?: Ref<HTMLButtonElement>;
  /** A class of the screen, beside the button's own. */
  className?: string;
};

export function Button({ variant = "primary", size = "md", className, ...rest }: Props) {
  return <RACButton {...rest} className={`btn btn-${variant} btn-${size}${className ? ` ${className}` : ""}`} />;
}
