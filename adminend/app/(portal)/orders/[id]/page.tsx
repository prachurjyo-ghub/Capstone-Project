"use client";

import { use } from "react";
import { SnapshotDetails } from "@/components/snapshot-details";
import { ActionForm } from "@/components/action-form";
import { ErrorBox, PageHeader } from "@/components/page";
import { Empty, Skeleton, Status } from "@/components/ui";
import { type Json } from "@/lib/admin";
import { useResource } from "@/lib/use-resource";
import { formatBdt, formatDhaka, idempotencyKey } from "@/lib/utils";

const rows = (value: unknown) =>
  Array.isArray(value) ? (value as Json[]) : [];
const show = (value: unknown) =>
  value === null || value === undefined || value === "" ? "—" : String(value);
const deliverySteps = [
  ["CONFIRMED", "Confirmed"],
  ["SUPPLIER_PREPARING", "Preparing"],
  ["READY_FOR_PICKUP", "Ready for pickup"],
  ["PICKED_UP", "Picked up"],
  ["IN_DELIVERY", "In delivery"],
  ["DELIVERED", "Delivered"],
  ["COMPLETED", "Completed"],
];

const bool = (value: string) => value === "true";

export default function OrderDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params),
    resource = useResource<Json>(`/admin/orders/${id}`);
  if (resource.loading) return <Skeleton />;
  if (resource.error || !resource.data)
    return (
      <ErrorBox
        message={resource.error || "Order not found"}
        retry={() => void resource.reload()}
      />
    );
  const order = resource.data,
    reload = () => resource.reload();
  const status = show(order.status);
  const currentStep = deliverySteps.findIndex(([value]) => value === status);
  const nextSteps = currentStep < 0 ? [] : deliverySteps.slice(currentStep + 1);
  const waitingForAdmin = status === "AWAITING_OPERATIONS_OFFER";
  const waitingForCustomer = status === "AWAITING_CUSTOMER_CONFIRMATION";
  const commission = order.commissionReservation as Json | null;
  const statusLabel = waitingForAdmin
    ? "Price offer"
    : waitingForCustomer
      ? "Waiting for customer"
      : status;
  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        eyebrow="ORDER OPERATIONS"
        title={show(order.orderNumber)}
        action={<Status value={statusLabel} />}
      />
      <section className="panel space-y-5 p-5 sm:p-6">
        <div>
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="section-title">Order summary</h2>
            <strong className="text-xl">
              {formatBdt(order.customerTotal)}
            </strong>
          </div>
          <ul className="mt-3 divide-y">
            {rows(order.items).map((item) => (
              <li
                className="flex justify-between gap-4 py-2 text-sm"
                key={show(item.id)}
              >
                <span>
                  {show(item.quantity)} × {show(item.description)}
                </span>
                <span className="shrink-0 font-medium">
                  {formatBdt(item.customerLineTotal)}
                </span>
              </li>
            ))}
          </ul>
          <dl className="mt-2 space-y-2 border-t pt-3 text-sm">
            {!waitingForAdmin && (
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Delivery charge</dt>
                <dd>{formatBdt(order.deliveryCharge)}</dd>
              </div>
            )}
            {!!Number(order.priorityCharge) && (
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Priority charge</dt>
                <dd>{formatBdt(order.priorityCharge)}</dd>
              </div>
            )}
            {commission && (
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">
                  {commission.status === "SETTLED"
                    ? "Commission revenue"
                    : "Supplier commission"}
                </dt>
                <dd className="text-right">
                  {formatBdt(commission.commissionAmount)} ·{" "}
                  {show(commission.status).toLowerCase()}
                </dd>
              </div>
            )}
          </dl>
        </div>
        {waitingForAdmin && (
          <div className="space-y-3 border-t pt-5">
            <h2 className="section-title">Send offer to customer</h2>
            <ActionForm
              endpoint={`/admin/orders/${id}/send-offer`}
              submit="Send to customer"
              fields={[
                {
                  name: "deliveryCharge",
                  label: "Delivery charge (৳)",
                  defaultValue: "0",
                  required: true,
                },
              ]}
              transform={(values) => ({
                deliveryCharge: values.deliveryCharge.trim(),
              })}
              onDone={reload}
            />
          </div>
        )}
        {waitingForCustomer && (
          <div className="border-t pt-5">
            <h2 className="section-title">Waiting for customer confirmation</h2>
            <p className="help">
              Delivery updates become available after the customer confirms.
            </p>
          </div>
        )}
        {nextSteps.length > 0 && (
          <div className="space-y-3 border-t pt-5">
            <h2 className="section-title">Update delivery</h2>
            <ActionForm
              key={status}
              endpoint={`/admin/orders/${id}/transitions`}
              submit="Update status"
              fields={[
                {
                  name: "toStatus",
                  label: "Delivery status",
                  type: "select",
                  options: nextSteps.map(([value, label]) => ({
                    value,
                    label,
                  })),
                  defaultValue: nextSteps.some(
                    ([value]) => value === "DELIVERED",
                  )
                    ? "DELIVERED"
                    : nextSteps[0][0],
                },
              ]}
              onDone={reload}
            />
          </div>
        )}
      </section>
      <details className="panel p-5">
        <summary className="cursor-pointer font-bold">
          History, financial records & exceptions
        </summary>
        <div className="mt-5 space-y-5">
          <SnapshotDetails title="Commission reservation" value={commission} />
          <SnapshotDetails
            title="Item reservations"
            value={rows(order.items).map((item) => ({
              part: item.description,
              source: item.fulfillmentSource,
              supplierAmount: formatBdt(item.supplierLineTotal),
              reservation: item.reservation?.status,
            }))}
          />
          <section className="grid gap-5 xl:grid-cols-[1.2fr_1fr]">
            <div className="panel p-5">
              <h2 className="section-title">Fulfillment timeline</h2>
              <div className="mt-5 border-l pl-5">
                {rows(order.history).map((event) => (
                  <div
                    className="relative pb-5 before:absolute before:-left-[25px] before:top-1 before:size-2 before:rounded-full before:bg-foreground"
                    key={show(event.id)}
                  >
                    <b>
                      {show(event.fromStatus)} → {show(event.toStatus)}
                    </b>
                    <p className="text-sm text-muted-foreground">
                      {formatDhaka(event.at)}
                      {event.note ? ` · ${show(event.note)}` : ""}
                    </p>
                  </div>
                ))}
              </div>
              <SnapshotDetails
                title="Delivery details"
                value={order.delivery}
              />
            </div>
            <div className="space-y-5">
              <div className="panel p-5">
                <h2 className="section-title">Report failure</h2>
                <ActionForm
                  endpoint={`/admin/orders/${id}/failures`}
                  submit="Record failure"
                  confirm="Record this failure? Reservation release occurs only when explicitly selected."
                  fields={[
                    { name: "code", label: "Failure code", required: true },
                    {
                      name: "reason",
                      label: "Audited reason",
                      type: "textarea",
                      required: true,
                    },
                    {
                      name: "releaseReservations",
                      label: "Release reservations",
                      type: "select",
                      options: [
                        { label: "No", value: "false" },
                        { label: "Yes — release exactly once", value: "true" },
                      ],
                    },
                  ]}
                  transform={(v) => ({
                    ...v,
                    releaseReservations: bool(v.releaseReservations),
                  })}
                  onDone={reload}
                />
              </div>
            </div>
          </section>
          {show((order.urgent as Json | undefined)?.eligibility) !==
            "NOT_APPLICABLE" && (
            <section className="panel p-5">
              <h2 className="section-title">Conditional urgent eligibility</h2>
              <p className="help">
                This records an operational assessment; it never promises
                universal 30–60-minute delivery or changes accepted charges.
              </p>
              <ActionForm
                endpoint={`/admin/orders/${id}/urgent-eligibility`}
                submit="Record urgent assessment"
                fields={[
                  {
                    name: "eligibility",
                    label: "Eligibility",
                    type: "select",
                    options: ["PENDING", "ELIGIBLE", "UNAVAILABLE"].map(
                      (value) => ({ label: value, value }),
                    ),
                  },
                  {
                    name: "basis",
                    label: "Audited basis",
                    type: "textarea",
                    required: true,
                  },
                  {
                    name: "estimatedWindowStart",
                    label: "Estimated start",
                    type: "datetime-local",
                  },
                  {
                    name: "estimatedWindowEnd",
                    label: "Estimated end",
                    type: "datetime-local",
                  },
                  {
                    name: "targetDeadlineAt",
                    label: "Target deadline",
                    type: "datetime-local",
                  },
                ]}
                transform={(v) => ({
                  eligibility: v.eligibility,
                  basis: v.basis,
                  estimatedWindowStart: v.estimatedWindowStart
                    ? new Date(v.estimatedWindowStart).toISOString()
                    : null,
                  estimatedWindowEnd: v.estimatedWindowEnd
                    ? new Date(v.estimatedWindowEnd).toISOString()
                    : null,
                  targetDeadlineAt: v.targetDeadlineAt
                    ? new Date(v.targetDeadlineAt).toISOString()
                    : null,
                })}
                onDone={reload}
              />
            </section>
          )}
          <DecisionQueues order={order} id={id} reload={reload} />
          <FinancialActions id={id} reload={reload} />
        </div>
      </details>
    </div>
  );
}

function DecisionQueues({
  order,
  id,
  reload,
}: {
  order: Json;
  id: string;
  reload: () => Promise<unknown>;
}) {
  const cancellations = rows(order.cancellationRequests),
    returned = order.return as Json | null;
  return (
    <section className="grid gap-5 xl:grid-cols-2">
      <div className="panel p-5">
        <h2 className="section-title">Cancellation decisions</h2>
        {cancellations.map((item) => (
          <div className="mt-4 rounded-xl border p-4" key={show(item.id)}>
            <Status value={show(item.status)} />
            <p className="my-3 text-sm">{show(item.reason)}</p>
            {show(item.status) === "PENDING" && (
              <ActionForm
                endpoint={`/admin/orders/${id}/cancellations/${show(item.id)}/decision`}
                submit="Record decision"
                confirm="Review stock and financial effects before continuing."
                fields={[
                  {
                    name: "decision",
                    label: "Decision",
                    type: "select",
                    options: [
                      { label: "Approve", value: "APPROVED" },
                      { label: "Reject", value: "REJECTED" },
                    ],
                  },
                  {
                    name: "reason",
                    label: "Decision reason",
                    type: "textarea",
                    required: true,
                  },
                ]}
                onDone={reload}
              />
            )}
          </div>
        ))}
        {!cancellations.length && <Empty label="No cancellation requests" />}
      </div>
      <div className="panel p-5">
        <h2 className="section-title">Return & inspection</h2>
        {returned ? (
          <div className="mt-4">
            <Status value={show(returned.status)} />
            <p className="my-3 text-sm">{show(returned.reason)}</p>
            {show(returned.status) === "REQUESTED" && (
              <ActionForm
                endpoint={`/admin/orders/${id}/returns/${show(returned.id)}/decision`}
                submit="Record return decision"
                fields={[
                  {
                    name: "decision",
                    label: "Decision",
                    type: "select",
                    options: [
                      { label: "Approve", value: "APPROVED" },
                      { label: "Reject", value: "REJECTED" },
                    ],
                  },
                  {
                    name: "reason",
                    label: "Reason",
                    type: "textarea",
                    required: true,
                  },
                  {
                    name: "refundRequired",
                    label: "Refund review required",
                    type: "select",
                    options: [
                      { label: "No", value: "false" },
                      { label: "Yes", value: "true" },
                    ],
                  },
                ]}
                transform={(v) => ({
                  ...v,
                  refundRequired: bool(v.refundRequired),
                })}
                onDone={reload}
              />
            )}{" "}
            {show(returned.status) === "APPROVED" && (
              <ActionForm
                endpoint={`/admin/orders/${id}/returns/${show(returned.id)}/receive`}
                submit="Confirm physical receipt"
                fields={[
                  { name: "note", label: "Receipt note", type: "textarea" },
                ]}
                transform={(v) => ({ note: v.note || null })}
                onDone={reload}
              />
            )}{" "}
            {show(returned.status) === "RECEIVED" && (
              <ActionForm
                endpoint={`/admin/orders/${id}/returns/${show(returned.id)}/inspect`}
                submit="Record inspection"
                confirm="Stock is restored only if restock is explicitly selected after inspection."
                fields={[
                  {
                    name: "note",
                    label: "Inspection findings",
                    type: "textarea",
                    required: true,
                  },
                  {
                    name: "restock",
                    label: "Restore inspected stock",
                    type: "select",
                    options: [
                      { label: "No", value: "false" },
                      { label: "Yes", value: "true" },
                    ],
                  },
                  {
                    name: "refundRequired",
                    label: "Refund required",
                    type: "select",
                    options: [
                      { label: "No", value: "false" },
                      { label: "Yes", value: "true" },
                    ],
                  },
                ]}
                transform={(v) => ({
                  note: v.note,
                  restock: bool(v.restock),
                  refundRequired: bool(v.refundRequired),
                })}
                onDone={reload}
              />
            )}
          </div>
        ) : (
          <Empty label="No return request" />
        )}
      </div>
    </section>
  );
}

function FinancialActions({
  id,
  reload,
}: {
  id: string;
  reload: () => Promise<unknown>;
}) {
  return (
    <section>
      <div className="mb-4">
        <h2 className="text-2xl font-black">External financial records</h2>
        <p className="help">
          These actions record activity performed outside PartsArc. They do not
          move money.
        </p>
      </div>
      <div className="grid gap-5 xl:grid-cols-3">
        <div className="panel p-5">
          <h3 className="section-title">Issue invoice</h3>
          <ActionForm
            endpoint={`/admin/finance/orders/${id}/invoices`}
            submit="Issue immutable invoice"
            confirm="Issue the invoice from the order snapshot?"
            fields={[
              {
                name: "dueAt",
                label: "Due date (optional)",
                type: "datetime-local",
              },
            ]}
            transform={(v) => ({
              dueAt: v.dueAt ? new Date(v.dueAt).toISOString() : null,
            })}
            onDone={reload}
          />
        </div>
        <div className="panel p-5">
          <h3 className="section-title">Record customer receipt</h3>
          <ActionForm
            endpoint={`/admin/finance/orders/${id}/payments`}
            submit="Record external receipt"
            confirm="Confirm that this payment already occurred externally."
            fields={[
              {
                name: "amount",
                label: "Amount (BDT)",
                type: "number",
                required: true,
              },
              { name: "method", label: "External method", required: true },
              {
                name: "externalReference",
                label: "External reference",
                required: true,
              },
              {
                name: "occurredAt",
                label: "Occurred at",
                type: "datetime-local",
                required: true,
              },
              { name: "note", label: "Safe note", type: "textarea" },
            ]}
            transform={(v) => ({
              ...v,
              occurredAt: new Date(v.occurredAt).toISOString(),
              idempotencyKey: idempotencyKey(
                `payment:${id}:${v.externalReference}`,
              ),
              note: v.note || null,
            })}
            onDone={reload}
          />
        </div>
        <div className="panel p-5">
          <h3 className="section-title">Create supplier payable</h3>
          <p className="help mb-4">
            Eligibility is derived from fulfillment; amounts cannot be supplied
            by the browser.
          </p>
          <ActionForm
            endpoint={`/admin/finance/orders/${id}/payables`}
            submit="Derive payable"
            confirm="Create the supplier liability from the immutable order?"
            fields={[]}
            onDone={reload}
          />
        </div>
      </div>
    </section>
  );
}
