"use client";

import { Button } from "@/components/ui/button";

/** Reloads the page the person was trying to open (the offline page is shown in its place while there is no connection). */
export function RetryButton() {
  return <Button onClick={() => window.location.reload()}>Try again</Button>;
}
