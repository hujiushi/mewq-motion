import { Link, useLocation } from "@tanstack/react-router";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useClientSettings } from "../../hooks/useSettings";
import { useQuietThreadShells } from "../../state/entities";
import { T, useGT, useMessages, msg } from "gt-react";
import {
  FilmIcon,
  FolderOpenIcon,
  HouseIcon,
  Layers3Icon,
  MessageSquareIcon,
  PlusIcon,
} from "lucide-react";
import type { MouseEvent } from "react";
import { getMainAppThreadTarget, useNavigateToMainApp } from "../sidebar/mainAppLocation";
import { Button } from "../ui/button";
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "../ui/sidebar";

export function MewqNavigation({
  onNewCreation,
  onOpenFolder,
}: {
  readonly onNewCreation: (event: MouseEvent) => void;
  readonly onOpenFolder: () => void;
}) {
  const gt = useGT();
  const developerMode = useClientSettings((settings) => settings.motionDeveloperMode);
  const pathname = useLocation({ select: (location) => location.pathname });
  const { isMobile, setOpenMobile } = useSidebar();
  const navigateToMainApp = useNavigateToMainApp();
  const closeMobile = () => {
    if (isMobile) setOpenMobile(false);
  };
  const onMotionPage = pathname.startsWith("/motion/") || pathname === "/";
  const simple = !developerMode || onMotionPage;
  const links = [
    { id: "home", Icon: HouseIcon, label: gt("Home") },
    { id: "templates", Icon: Layers3Icon, label: gt("Template center") },
    { id: "videos", Icon: FilmIcon, label: gt("My videos") },
  ];
  return (
    <SidebarGroup aria-label={gt("Motion workspace")}>
      <SidebarMenu>
        <SidebarMenuItem className="mb-3">
          <Button variant="motion" className="w-full" size="lg" onClick={onNewCreation}>
            <PlusIcon />
            <T>New video</T>
          </Button>
        </SidebarMenuItem>
        {links.map(({ id, Icon, label }) => (
          <SidebarMenuItem key={id}>
            <SidebarMenuButton
              variant="motion"
              size={simple ? "lg" : "default"}
              isActive={
                pathname === "/motion/" + id ||
                (pathname === "/" && id === "home") ||
                ((pathname === "/motion/start" || pathname === "/motion/skills") &&
                  id === "templates")
              }
              onClick={closeMobile}
              render={<Link to="/motion/$section" params={{ section: id }} />}
            >
              <Icon />
              <span>{label}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
        <SidebarMenuItem>
          <SidebarMenuButton size={simple ? "lg" : "default"} onClick={onOpenFolder}>
            <FolderOpenIcon />
            <span>
              <T>Open local folder</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
        {onMotionPage && getMainAppThreadTarget() ? (
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              onClick={() => {
                closeMobile();
                void navigateToMainApp();
              }}
            >
              <MessageSquareIcon />
              <span>
                <T>Resume conversation</T>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ) : null}
      </SidebarMenu>
      {simple ? <RecentThreads pathname={pathname} onOpen={closeMobile} /> : null}
    </SidebarGroup>
  );
}

function RecentThreads({ pathname, onOpen }: { pathname: string; onOpen: () => void }) {
  const m = useMessages();
  const threads = useQuietThreadShells();
  const recent = threads
    .filter((thread) => !thread.archivedAt && !thread.snoozedUntil && thread.visibleItemCount > 0)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 5);
  if (!recent.length) return null;
  return (
    <section className="mt-5 border-t border-sidebar-border pt-4">
      <h2 className="mb-2 px-3 text-xs font-medium text-muted-foreground">
        {m(msg("Recent Threads"))}
      </h2>
      <SidebarMenu>
        {recent.map(({ environmentId, id, title }) => (
          <SidebarMenuItem key={scopedThreadKey(scopeThreadRef(environmentId, id))}>
            <SidebarMenuButton
              isActive={pathname === `/${environmentId}/${id}`}
              onClick={onOpen}
              title={title}
              render={
                <Link to="/$environmentId/$threadId" params={{ environmentId, threadId: id }} />
              }
            >
              <MessageSquareIcon />
              <span className="truncate">{title}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </section>
  );
}
