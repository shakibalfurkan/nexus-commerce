import { Fragment, type ReactNode } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@nexus/ui/components/breadcrumb";
import { Separator } from "@nexus/ui/components/separator";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@nexus/ui/components/sidebar";
import { TooltipProvider } from "@nexus/ui/components/tooltip";
import { AppSidebar, type AppSidebarProps } from "./AppSidebar";

export interface DashboardBreadcrumb<To extends string> {
  label: string;
  to?: To;
}

export interface DashboardShellProps<To extends string>
  extends AppSidebarProps<To> {
  defaultOpen?: boolean;
  breadcrumbs?: DashboardBreadcrumb<To>[];
  children: ReactNode;
}

export function DashboardShell<To extends string>({
  defaultOpen = true,
  breadcrumbs = [],
  children,
  ...sidebarProps
}: DashboardShellProps<To>) {
  return (
    <TooltipProvider>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:ring-2 focus:ring-ring"
      >
        Skip to content
      </a>
      <SidebarProvider defaultOpen={defaultOpen}>
        <AppSidebar {...sidebarProps} />
        <SidebarInset id="main-content" tabIndex={-1} className="min-w-0">
          <header className="sticky top-0 z-10 flex min-h-12 shrink-0 items-center gap-2 border-b bg-background/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:px-6">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-1 h-4" />
            {breadcrumbs.length > 0 ? (
              <Breadcrumb aria-label="Breadcrumb" className="min-w-0">
                <BreadcrumbList className="min-w-0 truncate">
                  {breadcrumbs.map((crumb, index) => (
                    <Fragment key={`${crumb.label}-${index}`}>
                      {index > 0 ? <BreadcrumbSeparator /> : null}
                      <BreadcrumbItem>
                        {index === breadcrumbs.length - 1 ? (
                          <BreadcrumbPage>{crumb.label}</BreadcrumbPage>
                        ) : crumb.to !== undefined ? (
                          <BreadcrumbLink render={sidebarProps.renderLink(crumb.to)}>
                            {crumb.label}
                          </BreadcrumbLink>
                        ) : (
                          <span className="truncate text-foreground">
                            {crumb.label}
                          </span>
                        )}
                      </BreadcrumbItem>
                    </Fragment>
                  ))}
                </BreadcrumbList>
              </Breadcrumb>
            ) : (
              <span className="truncate text-sm font-medium text-muted-foreground">
                {sidebarProps.brand.name}
              </span>
            )}
          </header>
          <div className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
