"use client";

import { NetraUi as Ui, NetraUiStyles as Styles } from "netra-engine/ui/react";
import type { ComponentProps } from "react";

// Keep the RSC boundary in the application. The Worker runner cannot import a
// linked workspace's file: URL as a client reference after a module reload.
export function NetraUi(props: ComponentProps<typeof Ui>) { return <Ui {...props} />; }
export function NetraUiStyles() { return <Styles />; }
