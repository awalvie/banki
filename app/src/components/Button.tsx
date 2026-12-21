import { Button as RACButton, type ButtonProps as RACProps } from "react-aria-components";
import "./Button.css";

type Props = Omit<RACProps, "className"> & {
  variant?: "primary" | "secondary" | "quiet" | "danger";
  size?: "md" | "sm";
};

export function Button({ variant = "primary", size = "md", ...rest }: Props) {
  return <RACButton {...rest} className={`btn btn-${variant} btn-${size}`} />;
}
