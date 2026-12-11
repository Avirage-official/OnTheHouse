"use client";

import * as Tabs from "@radix-ui/react-tabs";
import type { ReactNode } from "react";

export default function ProfileTabs({ videoCount, videos, gig, needsReply, about }: {
  videoCount: number; videos: ReactNode; gig: ReactNode; needsReply: boolean; about: ReactNode;
}) {
  return (
    <Tabs.Root defaultValue="videos" className="pr-tabs">
      <Tabs.List className="pr-tablist" aria-label="Profile sections">
        <Tabs.Trigger value="videos" className="pr-tab">Videos <small>{videoCount}</small></Tabs.Trigger>
        <Tabs.Trigger value="gig" className="pr-tab">My gigs{needsReply && <i className="pr-alert" aria-label="Reply needed" />}</Tabs.Trigger>
        <Tabs.Trigger value="about" className="pr-tab">About</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="videos" className="pr-panel">{videos}</Tabs.Content>
      <Tabs.Content value="gig" className="pr-panel">{gig}</Tabs.Content>
      <Tabs.Content value="about" className="pr-panel">{about}</Tabs.Content>
    </Tabs.Root>
  );
}
