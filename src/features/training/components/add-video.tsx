"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { useWorkspace } from "@/components/shell/workspace-provider";
import { Button } from "@/components/ui/button";

import { GETTING_STARTED } from "../training";
import { VideoForm } from "./video-form";

export function AddVideo({ startOpen }: { startOpen: boolean }) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(startOpen);
  if (!ws.isAdmin) return null;
  if (!open)
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="training-add">
        <Plus aria-hidden /> Add a video
      </Button>
    );
  return (
    <VideoForm
      initial={{
        id: null,
        section: GETTING_STARTED,
        title: "",
        youtube_url: "",
        duration: "",
        audience: "everyone",
        steps: "",
        position: 0,
      }}
      onDone={() => setOpen(false)}
      onCancel={() => setOpen(false)}
    />
  );
}
