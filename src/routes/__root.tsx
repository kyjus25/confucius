import { createRootRoute, Outlet } from "@tanstack/react-router"
import { ThemeProvider } from "next-themes"
import { StoreProvider } from "@/lib/store"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Toaster } from "@/components/ui/sonner"
import { AppSidebar } from "@/components/app-sidebar"
import { CommandMenu, ShortcutsDialog } from "@/components/command-menu"

export const Route = createRootRoute({
  component: Root,
})

function Root() {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      <StoreProvider>
        <TooltipProvider delayDuration={300}>
          <SidebarProvider>
            <AppSidebar />
            <SidebarInset className="min-w-0">
              <Outlet />
            </SidebarInset>
          </SidebarProvider>
          <CommandMenu />
          <ShortcutsDialog />
          <Toaster position="bottom-right" />
        </TooltipProvider>
      </StoreProvider>
    </ThemeProvider>
  )
}
