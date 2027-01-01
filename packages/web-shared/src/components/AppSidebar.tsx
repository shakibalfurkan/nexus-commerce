import type { ReactElement } from "react";
import { ExternalLink, type LucideIcon } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@nexus/ui/components/sidebar";
import { NavUser, type SidebarUser } from "./NavUser";
import { isNavItemActive } from "../lib/sidebarState";

export interface SidebarNavLink<To extends string> {
  label: string;
  icon: LucideIcon;
  to: To;
}

export interface SidebarExternalLink {
  label: string;
  icon: LucideIcon;
  href: string;
}

export type SidebarNavItem<To extends string> =
  | SidebarNavLink<To>
  | SidebarExternalLink;

export interface SidebarNavSection<To extends string> {
  label?: string;
  items: SidebarNavItem<To>[];
}

export interface AppSidebarProps<To extends string> {
  brand: { name: string; shortName: string };
  sections: SidebarNavSection<To>[];
  secondarySections?: SidebarNavSection<To>[];
  currentPath: string;
  user: SidebarUser;
  isSigningOut?: boolean;
  onSignOut: () => void;
  renderLink: (to: To) => ReactElement;
}

function isExternal<To extends string>(
  item: SidebarNavItem<To>,
): item is SidebarExternalLink {
  return "href" in item;
}

function SidebarNavGroups<To extends string>({
  sections,
  currentPath,
  onNavigate,
  renderLink,
}: {
  sections: SidebarNavSection<To>[];
  currentPath: string;
  onNavigate: () => void;
  renderLink: (to: To) => ReactElement;
}) {
  return (
    <>
      {sections.map((section) => (
        <SidebarGroup key={section.label ?? section.items[0]?.label}>
          {section.label ? (
            <SidebarGroupLabel>{section.label}</SidebarGroupLabel>
          ) : null}
          <SidebarGroupContent>
            <SidebarMenu>
              {section.items.map((item) => {
                const Icon = item.icon;
                const external = isExternal(item);
                const isActive = external
                  ? false
                  : isNavItemActive(currentPath, item.to);

                return (
                  <SidebarMenuItem key={item.label}>
                    <SidebarMenuButton
                      isActive={isActive}
                      tooltip={item.label}
                      aria-current={isActive ? "page" : undefined}
                      aria-label={
                        external
                          ? `${item.label} (opens in a new tab)`
                          : undefined
                      }
                      onClick={onNavigate}
                      render={
                        external ? (
                          <a
                            href={item.href}
                            target="_blank"
                            rel="noreferrer"
                          />
                        ) : (
                          renderLink(item.to)
                        )
                      }
                    >
                      <Icon aria-hidden="true" />
                      <span>{item.label}</span>
                      {external ? (
                        <ExternalLink
                          className="ml-auto group-data-[collapsible=icon]:hidden"
                          aria-hidden="true"
                        />
                      ) : null}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </>
  );
}

export function AppSidebar<To extends string>({
  brand,
  sections,
  secondarySections = [],
  currentPath,
  user,
  isSigningOut = false,
  onSignOut,
  renderLink,
}: AppSidebarProps<To>) {
  const { setOpenMobile } = useSidebar();
  const closeMobile = () => setOpenMobile(false);

  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader className="px-2 py-3">
        <div className="flex h-12 items-center gap-2 rounded-md px-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground"
          >
            {brand.shortName}
          </span>
          <span className="truncate text-sm font-semibold group-data-[collapsible=icon]:sr-only">
            {brand.name}
          </span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarNavGroups
          sections={sections}
          currentPath={currentPath}
          onNavigate={closeMobile}
          renderLink={renderLink}
        />
        {secondarySections.length > 0 ? (
          <div className="mt-auto">
            <SidebarNavGroups
              sections={secondarySections}
              currentPath={currentPath}
              onNavigate={closeMobile}
              renderLink={renderLink}
            />
          </div>
        ) : null}
      </SidebarContent>
      <SidebarFooter>
        <NavUser user={user} onSignOut={onSignOut} isSigningOut={isSigningOut} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
