import { matchesRequestSearch } from "@/lib/request-navigation"
import { apiRequest } from "@/lib/services/auth"
import type { RequestCategory, RequestStatus, SourcingRequest } from "@/lib/types"

type InboxRow = { id: string; status: string; responseDeadlineAt: string | null; request: { id: string; requestNumber: string; urgency: string; title: string | null; vehicle: { make?: string; model?: string; year?: number } | null; deliveryArea: { area?: string; city?: string } | null; items: Array<{ id: string; description: string; quantity: number; category?: { name: string } | null }>; attachmentCount: number } }
type AssignmentDetail = Omit<InboxRow, "request"> & { request: Omit<InboxRow["request"], "attachmentCount"> & { attachments: unknown[]; attachmentCount?: number } }
const headers = (businessId: string) => ({ "x-business-id": businessId })
const requestStatus = (value: string): RequestStatus => value === "VIEWED" ? "viewed" : value === "QUOTED" ? "quoted" : value === "SKIPPED" ? "skipped" : "new"
const mapRequest = (row: AssignmentDetail): SourcingRequest => ({
  id: row.id, requestNumber: row.request.requestNumber, requestId: row.request.id, items: row.request.items, responseDeadlineAt: row.responseDeadlineAt,
  part: row.request.items.map((item) => item.description).join(", ") || row.request.title || "Sourcing request",
  vehicle: row.request.vehicle ? [row.request.vehicle.make, row.request.vehicle.model, row.request.vehicle.year].filter(Boolean).join(" ") : "Vehicle details pending",
  location: row.request.deliveryArea ? [row.request.deliveryArea.area, row.request.deliveryArea.city].filter(Boolean).join(", ") : "Area pending",
  qty: row.request.items.reduce((sum, item) => sum + item.quantity, 0), urgent: row.request.urgency === "URGENT",
  expires: row.responseDeadlineAt ? new Date(row.responseDeadlineAt).toLocaleString() : "No deadline",
  photo: (row.request.attachmentCount ?? row.request.attachments?.length ?? 0) > 0, note: "Customer contact and exact address are private.",
  status: requestStatus(row.status), category: row.request.items[0]?.category?.name as RequestCategory | undefined,
})

export async function getRequests(businessId: string): Promise<SourcingRequest[]> {
  const page = await apiRequest<{ items: InboxRow[] }>("/supplier/requests?pageSize=100", { headers: headers(businessId) })
  return page.items.map((row) => mapRequest(row as AssignmentDetail))
}
export async function getRequestInboxSummary(businessId: string) {
  const page = await apiRequest<{ items: InboxRow[] }>("/supplier/requests?pageSize=100", { headers: headers(businessId) })
  return page.items
}
export async function getRequestById(id: string, businessId: string) { return mapRequest(await apiRequest<AssignmentDetail>(`/supplier/requests/${id}`, { headers: headers(businessId) })) }
export async function markRequestViewed(id: string, businessId: string) { await apiRequest(`/supplier/requests/${id}/view`, { method: "POST", headers: headers(businessId) }) }
export async function skipRequest(id: string, businessId: string) { await apiRequest(`/supplier/requests/${id}/skip`, { method: "POST", headers: headers(businessId), body: JSON.stringify({ reason: "Supplier cannot fulfil this request" }) }); return { ok: true as const, data: { id } } }
export async function submitQuote(
  request: SourcingRequest,
  prices: Record<string, string>,
  quantities: Record<string, number>,
  supplierNotes: string,
  businessId: string,
  submitOfferKey: string,
) {
  return apiRequest("/supplier/quotations", {
    method: "POST",
    headers: headers(businessId),
    body: JSON.stringify({
      assignmentId: request.id,
      submitOfferKey,
      validUntil: request.responseDeadlineAt,
      supplierNotes: supplierNotes.trim() || null,
      items: (request.items ?? [])
        .filter((item) => (quantities[item.id] ?? item.quantity) > 0)
        .map((item) => ({
          requestItemId: item.id,
          description: item.description.trim() || "Requested part",
          condition: "USED",
          quantity: quantities[item.id] ?? item.quantity,
          supplierUnitPrice: prices[item.id]?.trim(),
        })),
    }),
  })
}
export function filterRequests(list: SourcingRequest[], filters: { tab?: RequestStatus; search?: string; urgency?: "all" | "urgent" | "standard"; category?: RequestCategory | "all" }) { return list.filter((r) => (!filters.tab || r.status === filters.tab) && (filters.urgency === "urgent" ? r.urgent : filters.urgency === "standard" ? !r.urgent : true) && (!filters.category || filters.category === "all" || r.category === filters.category) && matchesRequestSearch(r, filters.search ?? "")) }
export function countRequestsByStatus(list: SourcingRequest[]) { return { new: list.filter((r) => r.status === "new").length, viewed: list.filter((r) => r.status === "viewed").length, quoted: list.filter((r) => r.status === "quoted").length, skipped: list.filter((r) => r.status === "skipped").length } }
