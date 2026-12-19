import { createFileRoute, redirect } from "@tanstack/react-router"

// Legacy ticket URLs redirect to the unified card route.
export const Route = createFileRoute("/tickets/$ticketId")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/cards/$cardId", params: { cardId: params.ticketId } })
  },
})
