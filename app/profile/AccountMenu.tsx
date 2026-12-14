"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function AccountMenu({ initial, name }: { initial: string; name?: string }) {
  const router = useRouter();
  async function out() {
    await createClient().auth.signOut();
    router.push("/enter");
    router.refresh();
  }
  return (
    <Menu.Root>
      <Menu.Trigger className="am-btn" aria-label="Your account">{initial}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="am-menu" align="end" sideOffset={8}>
          {name && <div className="am-name">{name}</div>}
          <Menu.Item asChild><Link href="/profile" className="am-item">Profile</Link></Menu.Item>
          <Menu.Item asChild><Link href="/profile/edit" className="am-item">Edit profile</Link></Menu.Item>
          <Menu.Item asChild><Link href="/forgot" className="am-item">Change password</Link></Menu.Item>
          <Menu.Separator className="am-sep" />
          <Menu.Item className="am-item out" onSelect={out}>Sign out</Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
