import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { ArrowLeftIcon } from "lucide-react"
import { useStore } from "@/lib/store"
import { Page } from "@/components/page"
import { CardDetailContent } from "@/components/card/card-detail"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty"

export const Route = createFileRoute("/cards/$cardId")({
  component: CardDetailPage,
})

function CardDetailPage() {
  const { cardId } = Route.useParams()
  const navigate = useNavigate()
  const { get } = useStore()
  const card = get(cardId)

  if (!card) {
    return (
      <Page crumbs={[{ label: "Inbox", to: "/inbox" }, { label: "Not found" }]}>
        <Empty className="my-12 border">
          <EmptyHeader>
            <EmptyTitle>Card not found</EmptyTitle>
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

  const frozen = card.status !== "open" && card.status !== "snoozed" && card.status !== "responded"
  const backTo = card.kind === "dashboard" ? { label: "Home", to: "/" } : frozen ? { label: "History", to: "/history" } : { label: "Inbox", to: "/inbox" }

  return (
    <Page crumbs={[backTo, { label: card.title }]}>
      <CardDetailContent card={card} onClose={() => navigate({ to: card.kind === "dashboard" ? "/" : "/inbox" })} />
    </Page>
  )
}
