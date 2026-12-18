import { Switch as RACSwitch, type SwitchProps } from "react-aria-components";
import "./Switch.css";

export function Switch({ children, ...rest }: Omit<SwitchProps, "className" | "children"> & { children?: React.ReactNode }) {
  return (
    <RACSwitch {...rest} className="switch">
      <div className="switch-track">
        <div className="switch-thumb" />
      </div>
      {children}
    </RACSwitch>
  );
}
