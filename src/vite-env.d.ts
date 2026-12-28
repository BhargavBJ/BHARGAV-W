/// <reference types="vite/client" />
import "react";

declare module "react" {
  interface HTMLAttributes<T> {
    inert?: ""; // React 18 passes this through but does not know its type
  }
}
