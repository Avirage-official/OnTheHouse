"use client";

import * as Tabs from "@radix-ui/react-tabs";
import type { ReactNode } from "react";

export default function DiscoverTabs({ venues, creators, venueCount, wip }: { venues: ReactNode; creators: ReactNode; venueCount: number; wip: boolean }) {
  return (
    <Tabs.Root defaultValue="venues" className="pr-tabs">
      <Tabs.List className="pr-tablist" aria-label="Discover">
        <Tabs.Trigger value="venues" className="pr-tab">Venues <small>{venueCount}</small></Tabs.Trigger>
        <Tabs.Trigger value="creators" className="pr-tab">Creators {wip && <small className="pr-wip">WIP</small>}</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="venues" className="pr-panel">{venues}</Tabs.Content>
      <Tabs.Content value="creators" className="pr-panel">{creators}</Tabs.Content>
    </Tabs.Root>
  );
}
