import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { ArrowLeftIcon } from "lucide-react"
import { useTicket } from "@/lib/queries"
import { Skeleton } from "@/components/ui/skeleton"
import { Page } from "@/components/page"
import { TicketDetailContent } from "@/components/ticket/ticket-detail"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty"

export const Route = createFileRoute("/tickets/$ticketId")({
  component: TicketDetailPage,
})

function TicketDetailPage() {
  const { ticketId } = Route.useParams()
  const navigate = useNavigate()
  const { data: ticket, isPending } = useTicket(ticketId)

  if (isPending) {
    return (
      <Page crumbs={[{ label: "Inbox", to: "/inbox" }, { label: "Loading" }]}>
        <div className="space-y-4">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </Page>
    )
  }

  if (!ticket) {
    return (
      <Page crumbs={[{ label: "Inbox", to: "/inbox" }, { label: "Not found" }]}>
        <Empty className="my-12 border">
          <EmptyHeader>
            <EmptyTitle>Ticket not found</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild variant="outline" size="sm">
              <Link to="/inbox">
                <ArrowLeftIcon />
                Back to inbox
              </Link>
            </Button>
          </EmptyContent>
        </Empty>
      </Page>
    )
  }

  const frozen = ticket.status !== "open" && ticket.status !== "snoozed" && ticket.status !== "responded"
  const backTo = ticket.kind === "dashboard" ? { label: "Home", to: "/" } : frozen ? { label: "History", to: "/history" } : { label: "Inbox", to: "/inbox" }

  return (
    <Page crumbs={[backTo, { label: ticket.title }]}>
      <TicketDetailContent ticket={ticket} onClose={() => navigate({ to: ticket.kind === "dashboard" ? "/" : "/inbox" })} />
    </Page>
  )
}
