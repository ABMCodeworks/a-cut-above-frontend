import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Collapse,
  Divider,
  Drawer,
  Dropdown,
  Empty,
  Grid,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import type { MenuProps } from "antd";
import {
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  FilePdfOutlined,
  FilterOutlined,
  PlusOutlined,
  SettingOutlined,
  SearchOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import writeXlsxFile from "write-excel-file/browser";

import { useSearchParams } from "../lib/router";
import { reconcilePackingDraft } from "../lib/packingDraft";
import { matchesOrderSearch } from "../lib/orderSearch";
import { api, API_BASE } from "../api/client";
import type {
  AdminOrder,
  AdminOrderItem,
  AdminPermission,
  AdminWindow,
} from "../pages/admin/AdminDashboardPage";

const { Text, Title } = Typography;
const { useBreakpoint } = Grid;

const STATUS_OPTIONS = [
  { label: "Ready to Pack", value: "READY_TO_PACK" },
  { label: "Out for Delivery", value: "OUT_FOR_DELIVERY" },
  { label: "Delivered", value: "DELIVERED" },
];
const WHOLESALE_PACKING_FILTER = "__wholesale__";

type DeliverySchedule = {
  id: string;
  cutoffDate: string;
  deliveryDate: string;
  dropoffLocationId: string;
  dropoffLocation: { id: string; name: string };
  _count: { orders: number };
};

type ScheduleGroup = {
  scheduleId: string;
  schedule: DeliverySchedule | null;
  orders: AdminOrder[];
};

type LocationGroup = {
  locationId: string;
  locationName: string;
  schedules: Map<string, ScheduleGroup>;
  unscheduled: AdminOrder[];
};

type WeightEntry = {
  value?: number;
  unit: "kg" | "g";
};

type PackingStateItem = {
  itemId: string;
  packed: boolean;
  weights: WeightEntry[];
};

type AdminCreateProduct = {
  discountPercent?: string | number;
  discountStartsAt?: string | null;
  discountExpiresAt?: string | null;
  avgWeightG?: number | null;
  id: string;
  name: string;
  unit: string;
  stockQty?: number | null;
  isForProcessing?: boolean;
  retailPrice?: string | number | null;
  wholesalePrice?: string | number | null;
  price?: string | number | null;
  pricePerKg?: string | number | null;
  pricePerPack?: string | number | null;
};

type CreateOrderItem = {
  productDiscountPercent?: number;
  productId: string;
  qty: number;
};

type RemovedStockAction = "UNAVAILABLE" | "RETURN_TO_STOCK";
const REMOVED_STOCK_OPTIONS = [
  { value: "UNAVAILABLE", label: "Unavailable / missing — do not add to stock" },
  { value: "RETURN_TO_STOCK", label: "Packs are available — return to stock" },
];

function needsStockChoice(order: AdminOrder | null) {
  return Boolean(order && (order.stockReserved ?? (!isWholesaleOrder(order) || order.status === "OUT_FOR_DELIVERY" || order.status === "DELIVERED")));
}

function activeProductDiscount(product?: AdminCreateProduct) {
  const now = Date.now();
  const start = product?.discountStartsAt ? new Date(product.discountStartsAt).getTime() : null;
  const end = product?.discountExpiresAt ? new Date(product.discountExpiresAt).getTime() : null;
  if (start !== null && (!Number.isFinite(start) || start > now)) return 0;
  if (end !== null && (!Number.isFinite(end) || end <= now)) return 0;
  const percent = Number(product?.discountPercent || 0);
  return Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
}

function money(v: any) {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : "—";
}

function fmtDate(dt?: string | null) {
  if (!dt) return "—";
  const d = dayjs(dt);
  return d.isValid() ? d.format("D MMM YYYY, HH:mm") : "—";
}

function fmtDateOnly(dt?: string | null) {
  if (!dt) return "—";
  const d = dayjs(dt);
  return d.isValid() ? d.format("D MMM YYYY") : "—";
}

function isKgItem(it: AdminOrderItem) {
  return String((it as any).unit || "").toLowerCase() === "kg";
}

function orderLocationName(order: AdminOrder) {
  return String((order as any).dropoffLocation?.name || "").trim();
}

function orderAddress(order: AdminOrder) {
  const address = String((order as any).personalAddress || "").trim();
  return address;
}

function isWholesaleOrder(order: AdminOrder) {
  return String(order.pricingTier || "").toUpperCase() === "WHOLESALE";
}

function orderBelongsToWindow(order: AdminOrder, window?: AdminWindow) {
  if (!window) return false;
  if (String(order.windowId || "") === window.id) return true;

  // Older wholesale orders were saved without a window. Keep them in the
  // window in which they were created without leaking them into later runs.
  if (order.windowId || !isWholesaleOrder(order)) return false;

  const createdAt = new Date(order.createdAt).getTime();
  const startsAt = new Date(window.startsAt).getTime();
  const endsAt = new Date(window.endsAt).getTime();

  if (!Number.isFinite(createdAt) || !Number.isFinite(startsAt)) return false;
  if (window.isPermanent) return createdAt >= startsAt;

  return Number.isFinite(endsAt) && createdAt >= startsAt && createdAt <= endsAt;
}

function orderDisplayName(order: AdminOrder) {
  const businessName = String(order.businessName || "").trim();
  return isWholesaleOrder(order) && businessName
    ? businessName
    : String(order.customerName || "").trim();
}

function packedPacketCount(it: AdminOrderItem) {
  const packWeights = Array.isArray((it as any).packWeights)
    ? (it as any).packWeights
    : [];

  const packedCount = packWeights.filter((w: any) => {
    const value = Number(w?.value || 0);
    return Number.isFinite(value) && value > 0;
  }).length;

  if (packedCount > 0) return packedCount;

  const orderedQty = Number((it as any).qty || 0);
  return Number.isFinite(orderedQty) ? orderedQty : 0;
}

function itemAmountForList(it: AdminOrderItem) {
  if (isKgItem(it)) {
    const weight = Number((it as any).weightKg || 0);
    const packets = packedPacketCount(it);
    const packetLabel = `${packets} packet${packets === 1 ? "" : "s"}`;

    return Number.isFinite(weight) && weight > 0
      ? `${packetLabel} / ${weight.toFixed(3)} kg`
      : packetLabel;
  }

  return Number((it as any).qty || 0);
}

function itemProductLabel(item: AdminOrderItem) {
  const name = String((item as any).productName || "").trim() || "Item";
  const avgWeightG = Number((item as any).product?.avgWeightG || 0);

  if (!Number.isFinite(avgWeightG) || avgWeightG <= 0) return name;

  const weightLabel =
    avgWeightG >= 1000
      ? `${Number((avgWeightG / 1000).toFixed(3))} kg`
      : `${Math.round(avgWeightG)} g`;

  if (
    name.toLowerCase().replace(/\s+/g, "").includes(
      weightLabel.toLowerCase().replace(/\s+/g, ""),
    )
  ) {
    return name;
  }
  return `${name} (${weightLabel})`;
}

function orderProfit(order: AdminOrder) {
  if (order.posReversedAt) return 0;
  return (order.items || []).reduce((total, item) => {
    const costPrice = Number((item as any).product?.costPrice || 0);
    const revenue = Number((item as any).lineTotal || 0);
    const cost = isKgItem(item)
      ? costPrice * Number((item as any).weightKg || 0)
      : costPrice * Number((item as any).qty || 0);

    return total + revenue - cost;
  }, 0);
}

function normalizeWeightToKg(
  value: number | undefined | null,
  unit: "kg" | "g",
) {
  if (
    value === undefined ||
    value === null ||
    !Number.isFinite(Number(value))
  ) {
    return null;
  }

  return unit === "g" ? Number(value) / 1000 : Number(value);
}

function parseExistingWeights(item: any): WeightEntry[] {
  const raw = item.packWeights;

  if (!Array.isArray(raw)) {
    const qty = Math.max(0, Math.round(Number(item.qty || 0)));
    return Array.from({ length: qty }, () => ({
      value: undefined,
      unit: "g" as const,
    }));
  }

  const parsed = raw.map((w: any) => ({
    value:
      w?.value === null || w?.value === undefined ? undefined : Number(w.value),
    unit: w?.unit === "g" ? ("g" as const) : ("kg" as const),
  }));

  const qty = Math.max(0, Math.round(Number(item.qty || 0)));

  while (parsed.length < qty) {
    parsed.push({ value: undefined, unit: "g" });
  }

  return parsed.slice(0, qty);
}

function PackingItemRow({
  item,
  state,
  isMobile,
  onChangePacked,
  onChangeWeightValue,
  onChangeWeightUnit,
}: {
  item: AdminOrderItem;
  state: PackingStateItem;
  isMobile: boolean;
  onChangePacked: (checked: boolean) => void;
  onChangeWeightValue: (index: number, value: number | undefined) => void;
  onChangeWeightUnit: (index: number, unit: "kg" | "g") => void;
}) {
  const needsWeight = isKgItem(item);
  const qty = Math.max(0, Math.round(Number((item as any).qty || 0)));

  return (
    <Card size="small">
      <div style={{ display: "grid", gap: 10 }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: isMobile ? "1fr" : "2fr 1fr",
            gap: 12,
            alignItems: "start",
          }}
        >
          <div>
            <div style={{ fontWeight: 800 }}>
              {itemProductLabel(item)}
            </div>

            <Text type="secondary" style={{ fontSize: 12 }}>
              Qty: {qty} • Unit:{" "}
              {String((item as any).unit || "").toLowerCase()}
            </Text>
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: isMobile ? "flex-start" : "flex-end",
              gap: 8,
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <Checkbox
              checked={state.packed}
              onChange={(e) => onChangePacked(e.target.checked)}
            >
              Packed
            </Checkbox>
          </div>
        </div>

        {needsWeight ? (
          <div style={{ display: "grid", gap: 8 }}>
            {Array.from({ length: qty }).map((_, idx) => {
              const entry = state.weights[idx] || {
                value: undefined,
                unit: "g" as const,
              };

              return (
                <div
                  key={idx}
                  style={{
                    display: "flex",
                    gap: 8,
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  <Text style={{ minWidth: 56 }}>Pack {idx + 1}</Text>

                  <InputNumber
                    value={entry.value}
                    onChange={(v) =>
                      onChangeWeightValue(
                        idx,
                        v === null ? undefined : Number(v),
                      )
                    }
                    placeholder="Weight"
                    min={0}
                    step={entry.unit === "g" ? 1 : 0.1}
                    style={{ width: isMobile ? 120 : 140 }}
                  />

                  <Select
                    value={entry.unit}
                    onChange={(v) => onChangeWeightUnit(idx, v)}
                    style={{ width: 80 }}
                    options={[
                      { label: "kg", value: "kg" },
                      { label: "g", value: "g" },
                    ]}
                  />

                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {entry.value !== undefined
                      ? `= ${(normalizeWeightToKg(entry.value, entry.unit) || 0).toFixed(3)} kg`
                      : "Enter weight"}
                  </Text>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function OrderTable({
  orders,
  isMobile,
  expandedRowKeys,
  onExpandedRowKeysChange,
  onStatusUpdate,
  onDelete,
  onDownloadDeliveryNote,
  selectedRowKeys,
  onSelectedRowKeysChange,
  onOpenPacking,
  onEdit,
  onOpenWaste,
  onOpenAmend,
  onReversePos,
}: {
  orders: AdminOrder[];
  isMobile: boolean;
  expandedRowKeys: React.Key[];
  onExpandedRowKeysChange: (keys: React.Key[]) => void;
  onStatusUpdate: (orderId: string, status: string) => Promise<void>;
  onDelete: (orderId: string, orderNo: string) => Promise<void>;
  onDownloadDeliveryNote: (order: AdminOrder) => void;
  selectedRowKeys: React.Key[];
  onSelectedRowKeysChange: (keys: React.Key[]) => void;
  onOpenPacking: (order: AdminOrder) => void;
  onEdit: (order: AdminOrder) => void;
  onOpenWaste: (order: AdminOrder, item: AdminOrderItem) => void;
  onOpenAmend: (order: AdminOrder, item: AdminOrderItem) => void;
  onReversePos?: (order: AdminOrder) => void;
}) {
  const expandedColumns = useMemo(
    () =>
      [
        {
          title: "Item",
          key: "productName",
          render: (_: any, it: AdminOrderItem) => {
            const name = itemProductLabel(it);
            const unit = String((it as any).unit || "").toLowerCase();
            const unitPrice = (it as any).unitPrice;
            const label = unit === "kg" ? "Price / kg" : "Price / pack";

            return (
              <div style={{ display: "grid", gap: 2 }}>
                <div style={{ fontWeight: 800 }}>{name}</div>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {label}:{" "}
                  <span style={{ fontWeight: 800 }}>{money(unitPrice)}</span>
                </Text>
              </div>
            );
          },
        },
        {
          title: "Qty",
          dataIndex: "qty",
          key: "qty",
          width: 80,
          render: (v: any) => Number(v || 0),
        },
        {
          title: "Weight",
          key: "weightKg",
          width: 160,
          render: (_: any, it: AdminOrderItem) => {
            if (!isKgItem(it)) return <Tag>Pack</Tag>;

            const weights = Array.isArray((it as any).packWeights)
              ? (it as any).packWeights
              : [];

            return weights.length ? (
              <div style={{ display: "grid", gap: 4 }}>
                {weights.map((w: any, i: number) => (
                  <Tag key={i} color="green">
                    Pack {i + 1}: {Number(w.value || 0)} {w.unit || "kg"}
                  </Tag>
                ))}
              </div>
            ) : (
              <Tag color="gold">Missing</Tag>
            );
          },
        },
        {
          title: "Line",
          key: "lineTotal",
          width: 250,
          render: (_: any, it: AdminOrderItem) => {
            const order = (it as any).__order as AdminOrder;

            return (
              <Space>
                <span>{money((it as any).lineTotal)}</span>
                {String(order.status).toUpperCase() !== "DELIVERED" ? (
                  <Button size="small" onClick={() => onOpenAmend(order, it)}>
                    Adjust
                  </Button>
                ) : null}
                <Button
                  danger
                  size="small"
                  disabled={Boolean(order.posRequestId)}
                  onClick={() => onOpenWaste(order, it)}
                >
                  Waste
                </Button>
              </Space>
            );
          },
        },
      ] as any[],
    [onOpenAmend, onOpenWaste],
  );

  const columns = useMemo(
    () =>
      [
        {
          title: "Order",
          dataIndex: "orderNo",
          key: "orderNo",
          width: isMobile ? 128 : 150,
          fixed: isMobile ? "left" : undefined,
          render: (value: string, row: AdminOrder) => (
            <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
              <span
                style={{
                  display: "block",
                  fontWeight: 800,
                  lineHeight: 1.25,
                  overflowWrap: "anywhere",
                  whiteSpace: "normal",
                }}
              >
                {value || "—"}
              </span>
              {row.posRequestId && <Tag color="purple">Point of Sale</Tag>}
              {row.posReversedAt && <Tooltip title={`${fmtDate(row.posReversedAt)} · ${row.posReversalReason}`}><Tag color="red">Reversed</Tag></Tooltip>}
              <Text type="secondary" style={{ fontSize: 11, lineHeight: 1.25 }}>
                {new Date(row.createdAt).toLocaleDateString()}
              </Text>
            </div>
          ),
        },
        {
          title: "Customer",
          key: "customerName",
          width: isMobile ? 180 : 220,
          render: (_: any, row: AdminOrder) => {
            const isWholesale =
              String(row.pricingTier || "").toUpperCase() === "WHOLESALE";
            const businessName = String(row.businessName || "").trim();

            return (
              <div style={{ display: "grid", gap: 3, minWidth: 0 }}>
                <span
                  style={{
                    overflowWrap: "anywhere",
                    whiteSpace: "normal",
                    fontWeight: isWholesale ? 800 : undefined,
                    lineHeight: 1.3,
                  }}
                >
                  {isWholesale && businessName ? businessName : row.customerName}
                </span>
                {isWholesale ? (
                  <Text
                    type="secondary"
                    style={{ fontSize: 11, overflowWrap: "anywhere" }}
                  >
                    Contact: {row.customerName}
                  </Text>
                ) : null}
                <Text type="secondary" style={{ fontSize: 11 }}>
                  {row.customerPhone || "No phone number"}
                </Text>
                {isWholesale ? (
                  <Tag color="geekblue" style={{ width: "fit-content", margin: 0 }}>
                    Wholesale
                  </Tag>
                ) : null}
              </div>
            );
          },
        },
        {
          title: "Status",
          dataIndex: "status",
          key: "status",
          width: isMobile ? 164 : 180,
          render: (_: any, row: AdminOrder) => (
            <Select
              value={row.status}
              style={{ width: "100%" }}
              onChange={(v) => onStatusUpdate(row.id, v)}
              options={STATUS_OPTIONS}
              size={isMobile ? "large" : "middle"}
            />
          ),
        },
        ...(!isMobile
          ? ([
              {
                title: "Delivery",
                key: "deliveryDate",
                width: 145,
                render: (_: any, row: AdminOrder) =>
                  row.requestedDeliveryDate ? (
                    <div style={{ display: "grid", gap: 2 }}>
                      <Tag color="purple" style={{ width: "fit-content" }}>
                        Requested
                      </Tag>
                      <span>{fmtDateOnly(row.requestedDeliveryDate)}</span>
                    </div>
                  ) : row.deliverySchedule?.deliveryDate ? (
                    fmtDateOnly(row.deliverySchedule.deliveryDate)
                  ) : (
                    "—"
                  ),
              },
            ] as any[])
          : []),
        {
          title: "Fulfilment",
          key: "packing",
          width: isMobile ? 150 : 170,
          render: (_: any, row: AdminOrder) => {
            const status = String(row.status || "").toUpperCase();
            const canPack =
              status === "ORDER_PLACED" || status === "READY_TO_PACK";

            if (status === "DELIVERED") {
              return <Tag color="green">Delivered</Tag>;
            }

            if (canPack) {
              return (
                <Button type="primary" onClick={() => onOpenPacking(row)}>
                  Pack Order
                </Button>
              );
            }

            return (
              <div style={{ display: "grid", gap: 5 }}>
                <Tag color="blue" style={{ width: "fit-content", margin: 0 }}>
                  Packed
                </Tag>
                <Text type="secondary" style={{ fontSize: 11 }}>
                  By {row.packerInitials?.toUpperCase() || "—"}
                  {Number(row.bagCount) > 0
                    ? ` • ${Number(row.bagCount)} bag${Number(row.bagCount) === 1 ? "" : "s"}`
                    : ""}
                </Text>
              </div>
            );
          },
        },
        {
          title: "Total",
          key: "total",
          width: 125,
          render: (_: any, row: AdminOrder) => (
            <div style={{ display: "grid", gap: 2 }}>
              <span>{money(row.posReversedAt ? 0 : row.total)}</span>
              {row.posReversedAt && <Text type="secondary" style={{ fontSize: 11 }}>Original {money(row.total)}</Text>}
              <Text type="secondary" style={{ fontSize: 11 }}>
                Profit {money(orderProfit(row))}
              </Text>
            </div>
          ),
        },
        {
          title: "",
          key: "actions",
          width: 124,
          render: (_: any, row: AdminOrder) => (
            <Space size={4} wrap={false}>
              {row.posRequestId && !row.posReversedAt && onReversePos && <Tooltip title="Reverse POS sale"><Button aria-label="Reverse POS sale" danger size="small" icon={<UndoOutlined />} onClick={() => onReversePos(row)} /></Tooltip>}
              {String(row.status).toUpperCase() !== "DELIVERED" ? (
                <Tooltip title="Edit order">
                  <Button
                    aria-label="Edit order"
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() => onEdit(row)}
                  />
                </Tooltip>
              ) : null}
              <Tooltip title="Download delivery note">
                <Button
                  aria-label="Download delivery note"
                  size="small"
                  icon={<FilePdfOutlined />}
                  onClick={() => onDownloadDeliveryNote(row)}
                />
              </Tooltip>
              <Tooltip title="Delete order">
                <Button aria-label="Delete order" disabled={!!row.posRequestId} danger size="small"
                  icon={<DeleteOutlined />} onClick={() => onDelete(row.id, row.orderNo)} />
              </Tooltip>
            </Space>
          ),
        },
      ] as any[],
    [
      isMobile,
      onDelete,
      onDownloadDeliveryNote,
      onReversePos,
      onEdit,
      onOpenPacking,
      onStatusUpdate,
    ],
  );

  const rowSelection = {
    selectedRowKeys,
    onChange: (keys: React.Key[]) => onSelectedRowKeysChange(keys),
    preserveSelectedRowKeys: true,
  };

  return (
    <Table
      rowKey={(r) => r.id}
      rowSelection={rowSelection}
      dataSource={orders}
      columns={columns}
      size={isMobile ? "small" : "middle"}
      tableLayout="fixed"
      scroll={{ x: isMobile ? 980 : 1050 }}
      pagination={{ pageSize: 20, showSizeChanger: false }}
      expandable={{
        expandedRowKeys,
        onExpandedRowsChange: (keys) => onExpandedRowKeysChange([...keys]),
        expandedRowRender: (order) => {
          const stableItems = [...(order.items || [])]
            .map((item: any) => ({
              ...item,
              __order: order,
            }))
            .sort(
              (a: any, b: any) =>
                String(a.productName || "").localeCompare(
                  String(b.productName || ""),
                ) || String(a.id).localeCompare(String(b.id)),
            );

          return (
            <div style={{ padding: isMobile ? 4 : 8 }}>
              {order.posReversedAt && <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={`POS sale reversed · ${fmtDate(order.posReversedAt)}`} description={order.posReversalReason} />}
              {String(order.pricingTier || "").toUpperCase() ===
              "WHOLESALE" ? (
                <Alert
                  type="info"
                  showIcon
                  message="Wholesale business order"
                  description={
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: isMobile
                          ? "1fr"
                          : "repeat(2, minmax(0, 1fr))",
                        gap: 8,
                        marginTop: 8,
                      }}
                    >
                      <div>
                        <Text type="secondary">Business</Text>
                        <div style={{ fontWeight: 800 }}>
                          {order.businessName || "—"}
                        </div>
                      </div>
                      <div>
                        <Text type="secondary">Point of contact</Text>
                        <div style={{ fontWeight: 800 }}>
                          {order.customerName || "—"}
                        </div>
                      </div>
                      <div>
                        <Text type="secondary">Phone</Text>
                        <div style={{ fontWeight: 800 }}>
                          {order.customerPhone || "—"}
                        </div>
                      </div>
                      <div>
                        <Text type="secondary">Requested delivery</Text>
                        <div style={{ fontWeight: 800 }}>
                          {fmtDateOnly(order.requestedDeliveryDate)}
                        </div>
                      </div>
                      <div style={{ gridColumn: isMobile ? undefined : "1 / -1" }}>
                        <Text type="secondary">Delivery address / area</Text>
                        <div style={{ fontWeight: 800 }}>
                          {order.personalAddress || "—"}
                        </div>
                      </div>
                      {order.notes ? (
                        <div
                          style={{
                            gridColumn: isMobile ? undefined : "1 / -1",
                          }}
                        >
                          <Text type="secondary">Delivery notes</Text>
                          <div>{order.notes}</div>
                        </div>
                      ) : null}
                    </div>
                  }
                  style={{ marginBottom: 12 }}
                />
              ) : null}

              {(order as any).packerInitials ? (
                <div style={{ marginBottom: 10 }}>
                  <Text type="secondary">Packed by: </Text>
                  <Tag color="blue">
                    {String((order as any).packerInitials).toUpperCase()}
                  </Tag>
                </div>
              ) : null}

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "1fr" : "auto auto auto",
                  gap: 8,
                  marginBottom: 12,
                }}
              >
                <Button
                  block={isMobile}
                  icon={<FilePdfOutlined />}
                  onClick={() =>
                    window.open(
                      `${API_BASE}/api/admin/orders/${order.id}/packing-slip.pdf`,
                      "_blank",
                    )
                  }
                >
                  Packing Slip PDF
                </Button>

                <Button
                  block={isMobile}
                  icon={<FilePdfOutlined />}
                  onClick={() =>
                    window.open(
                      `${API_BASE}/api/admin/orders/${order.id}/invoice.pdf`,
                      "_blank",
                    )
                  }
                >
                  Invoice PDF
                </Button>

                <Button
                  block={isMobile}
                  icon={<FilePdfOutlined />}
                  onClick={() =>
                    window.open(
                      `${API_BASE}/api/admin/orders/${order.id}/delivery-note.pdf`,
                      "_blank",
                    )
                  }
                >
                  Delivery Note PDF
                </Button>
              </div>

              <Table
                size="small"
                rowKey={(i) => i.id}
                dataSource={stableItems}
                pagination={false}
                columns={expandedColumns}
                scroll={isMobile ? { x: 760 } : undefined}
              />
            </div>
          );
        },
      }}
    />
  );
}

export default function OrdersTab({
  loading,
  orders,
  windows = [],
  onReload,
  permissions: _permissions,
}: {
  loading: boolean;
  orders: AdminOrder[];
  windows?: AdminWindow[];
  onReload: () => void;
  permissions?: AdminPermission[];
}) {
  const screens = useBreakpoint();
  const isMobile = !screens.md;

  const canReversePos = Boolean(_permissions?.some(permission => permission === "admin.full" || permission === "pos.manage"));
  const [deletingOrder, setDeletingOrder] = useState<{
    id: string; orderNo: string; expectedUpdatedAt: string; noStockReturnReason?: string | null;
    items: { id: string; productId: string; name: string; qty: number; stockQty: number; canReturn: boolean }[];
  } | null>(null);
  const [returnItemIds, setReturnItemIds] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [reversingOrder, setReversingOrder] = useState<AdminOrder | null>(null);
  const [reversalReason, setReversalReason] = useState("");
  const [savingReversal, setSavingReversal] = useState(false);
  const [displayOrders, setDisplayOrders] = useState([] as AdminOrder[]);
  const [schedules, setSchedules] = useState([] as DeliverySchedule[]);
  const [selectedRowKeys, setSelectedRowKeys] = useState([] as React.Key[]);
  const [orderView, setOrderView] = useState<"active" | "archive">("active");
  const [purchaseTypeFilter, setPurchaseTypeFilter] = useState<
    "ALL" | "RETAIL" | "WHOLESALE" | "POS"
  >("ALL");

  const [auditSearchParams] = useSearchParams();
  const auditOrderId = auditSearchParams.get("orderId");
  const [orderSearch, setOrderSearch] = useState("");
  const [filterLocationId, setFilterLocationId] = useState("");
  const [filterScheduleId, setFilterScheduleId] = useState("");

  const [bulkStatus, setBulkStatus] = useState("READY_TO_PACK");
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);

  const [sendWhatsApp, setSendWhatsApp] = useState(true);

  const [packingOpen, setPackingOpen] = useState(false);
  const [packingScheduleId, setPackingScheduleId] = useState("");

  const [deliveryRunOpen, setDeliveryRunOpen] = useState(false);
  const [deliveryRunWindowId, setDeliveryRunWindowId] = useState("");
  const [deliveryRunScheduleId, setDeliveryRunScheduleId] = useState("");
  const [deliveryRunLocationId, setDeliveryRunLocationId] = useState("");
  const [deliveryRunPurchaseType, setDeliveryRunPurchaseType] = useState<
    "ALL" | "RETAIL" | "WHOLESALE" | "POS"
  >("ALL");

  const [expandedRowKeys, setExpandedRowKeys] = useState<React.Key[]>([]);

  const [packingShortages, setPackingShortages] = useState<Array<{ productId: string; productName: string; requested: number; available: number }>>([]);
  const [packingOrder, setPackingOrder] = useState<AdminOrder | null>(null);
  const [packingItems, setPackingItems] = useState<
    Record<string, PackingStateItem>
  >({});
  const [packingInitialsOpen, setPackingInitialsOpen] = useState(false);
  const [packerInitials, setPackerInitials] = useState("");
  const [packingBagCount, setPackingBagCount] = useState<number | null>(null);
  const [savingPacking, setSavingPacking] = useState(false);

  const [wasteModalOpen, setWasteModalOpen] = useState(false);
  const [wasteOrder, setWasteOrder] = useState<AdminOrder | null>(null);
  const [wasteItem, setWasteItem] = useState<AdminOrderItem | null>(null);
  const [wasteQty, setWasteQty] = useState<number>(1);
  const [savingWaste, setSavingWaste] = useState(false);

  const [amendOrder, setAmendOrder] = useState<AdminOrder | null>(null);
  const [amendItem, setAmendItem] = useState<AdminOrderItem | null>(null);
  const [amendQty, setAmendQty] = useState<number>(0);
  const [amendReason, setAmendReason] = useState("");
  const [amendStockAction, setAmendStockAction] = useState<RemovedStockAction>("UNAVAILABLE");
  const [savingAmend, setSavingAmend] = useState(false);

  const [createOrderOpen, setCreateOrderOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<AdminOrder | null>(null);
  const [removedStockAction, setRemovedStockAction] = useState<RemovedStockAction>();
  const [adminProducts, setAdminProducts] = useState<AdminCreateProduct[]>([]);
  const [savingCreateOrder, setSavingCreateOrder] = useState(false);
  const [createCustomerName, setCreateCustomerName] = useState("");
  const [createCustomerPhone, setCreateCustomerPhone] = useState("");
  const [createCustomerEmail, setCreateCustomerEmail] = useState("");
  const [createBusinessName, setCreateBusinessName] = useState("");
  const [createRequestedDeliveryDate, setCreateRequestedDeliveryDate] =
    useState("");
  const [createPersonalAddress, setCreatePersonalAddress] = useState("");
  const [createPricingTier, setCreatePricingTier] = useState<
    "RETAIL" | "WHOLESALE"
  >("RETAIL");
  const [createDropoffLocationId, setCreateDropoffLocationId] = useState("");
  const [createDeliveryScheduleId, setCreateDeliveryScheduleId] = useState("");
  const [createNotes, setCreateNotes] = useState("");
  const [createWhatsAppConsent, setCreateWhatsAppConsent] = useState(false);
  const [createOrderDiscountPercent, setCreateOrderDiscountPercent] = useState(0);
  const [createItems, setCreateItems] = useState<CreateOrderItem[]>([
    { productId: "", qty: 1 },
  ]);

  const reducedOrderItems = (editingOrder?.items || []).flatMap(item => {
    const nextQty = createItems.filter(row => row.productId === item.productId)
      .reduce((total, row) => total + Math.max(0, Number(row.qty || 0)), 0);
    const removed = Math.ceil(Number(item.qty)) - Math.ceil(nextQty);
    return removed > 0 ? [{ productName: item.productName, removed }] : [];
  });

  useEffect(() => {
    const normalized = (orders || []).map((o) => ({
      ...o,
      status: o.status === "ORDER_PLACED" ? "READY_TO_PACK" : o.status,
    }));

    setDisplayOrders(normalized);
  }, [orders]);

  useEffect(() => {
    const order = auditOrderId ? orders.find(order => order.id === auditOrderId) : null;
    if (!order) return;
    setOrderSearch(order.orderNo);
    setOrderView(order.status === "DELIVERED" ? "archive" : "active");
    setFilterLocationId(""); setFilterScheduleId(""); setPurchaseTypeFilter("ALL");
    setExpandedRowKeys([order.id]);
  }, [auditOrderId, orders]);

  useEffect(() => {
    api
      .get("/api/admin/delivery-schedules")
      .then((res) => setSchedules(res.data?.schedules || []))
      .catch(() => { });
  }, [orders]);

  useEffect(() => {
    if (!createOrderOpen) return;

    api
      .get("/api/admin/products")
      .then((res) => setAdminProducts(res.data?.products || []))
      .catch(() => message.error("Failed to load products"));
  }, [createOrderOpen]);

  const locationOptions = useMemo(() => {
    const seen = new Map<string, string>();

    for (const s of schedules) {
      seen.set(s.dropoffLocation.id, s.dropoffLocation.name);
    }

    return Array.from(seen.entries()).map(([id, name]) => ({
      value: id,
      label: name,
    }));
  }, [schedules]);

  const scheduleOptionsForFilter = useMemo(() => {
    return schedules
      .filter(
        (s) => !filterLocationId || s.dropoffLocationId === filterLocationId,
      )
      .map((s) => ({
        value: s.id,
        label: `${s.dropoffLocation.name} — Cutoff: ${fmtDate(s.cutoffDate)} → Delivery: ${fmtDate(s.deliveryDate)}`,
      }));
  }, [schedules, filterLocationId]);

  const createScheduleOptions = useMemo(() => {
    return schedules
      .filter(
        (s) =>
          !createDropoffLocationId ||
          s.dropoffLocationId === createDropoffLocationId,
      )
      .map((s) => ({
        value: s.id,
        label: `${s.dropoffLocation.name} — Cutoff: ${fmtDate(s.cutoffDate)} → Delivery: ${fmtDate(s.deliveryDate)}`,
      }));
  }, [schedules, createDropoffLocationId]);

  const productOptions = useMemo(
    () =>
      adminProducts
        .filter((p) => !p.isForProcessing)
        .map((p) => {
          const grams = Number(p.avgWeightG || 0);
          const size = grams >= 1000 ? `${grams / 1000} kg` : `${grams} g`;
          const unit = String(p.unit || "pack");
          const description = grams > 0
            ? `${size} ${unit.toLowerCase() === "kg" ? "avg / pack" : "pack"}`
            : unit;
          return { value: p.id, label: `${p.name} (${description})` };
        }),
    [adminProducts],
  );

  const currentWindowId = useMemo(() => {
    const now = Date.now();

    const current = windows.find((w) => {
      if (!w.isActive) return false;
      if (w.isPermanent) return true;

      const startsAt = new Date(w.startsAt).getTime();
      const endsAt = new Date(w.endsAt).getTime();

      return (
        Number.isFinite(startsAt) &&
        Number.isFinite(endsAt) &&
        startsAt <= now &&
        endsAt >= now
      );
    });

    return current?.id || windows.find((w) => w.isActive)?.id || "";
  }, [windows]);

  useEffect(() => {
    if (!deliveryRunWindowId && currentWindowId) {
      setDeliveryRunWindowId(currentWindowId);
    }
  }, [currentWindowId, deliveryRunWindowId]);

  const selectedDeliveryRunWindowId = deliveryRunWindowId || currentWindowId;

  const activeExportScheduleIds = useMemo(() => {
    return new Set(
      displayOrders
        .filter(
          (order) =>
            String(order.status || "").toUpperCase() !== "DELIVERED" &&
            (!currentWindowId ||
              String((order as any).windowId || "") === currentWindowId),
        )
        .map((order) => String((order as any).deliveryScheduleId || ""))
        .filter(Boolean),
    );
  }, [displayOrders, currentWindowId]);

  const hasActiveWholesaleOrders = useMemo(
    () =>
      displayOrders.some(
        (order) =>
          isWholesaleOrder(order) &&
          String(order.status || "").toUpperCase() !== "DELIVERED",
      ),
    [displayOrders],
  );

  const packingScheduleOptions = useMemo(() => {
    const options = schedules
      .filter((schedule) => activeExportScheduleIds.has(schedule.id))
      .map((schedule) => ({
        value: schedule.id,
        label: `${schedule.dropoffLocation.name} — ${fmtDate(schedule.cutoffDate)} → ${fmtDate(schedule.deliveryDate)}`,
      }));

    return hasActiveWholesaleOrders
      ? [
          {
            value: WHOLESALE_PACKING_FILTER,
            label: "Wholesale Business Orders",
          },
          ...options,
        ]
      : options;
  }, [schedules, activeExportScheduleIds, hasActiveWholesaleOrders]);

  const deliveryRunScheduleOptions = useMemo(
    () =>
      schedules
        .filter(
          (schedule) =>
            activeExportScheduleIds.has(schedule.id) &&
            (!deliveryRunLocationId ||
              schedule.dropoffLocationId === deliveryRunLocationId),
        )
        .map((schedule) => ({
          value: schedule.id,
          label: `${schedule.dropoffLocation.name} — ${fmtDate(schedule.cutoffDate)} → ${fmtDate(schedule.deliveryDate)}`,
        })),
    [schedules, activeExportScheduleIds, deliveryRunLocationId],
  );

  useEffect(() => {
    if (
      packingScheduleId &&
      packingScheduleId !== WHOLESALE_PACKING_FILTER &&
      !activeExportScheduleIds.has(packingScheduleId)
    ) {
      setPackingScheduleId("");
    }
    if (
      packingScheduleId === WHOLESALE_PACKING_FILTER &&
      !hasActiveWholesaleOrders
    ) {
      setPackingScheduleId("");
    }
  }, [packingScheduleId, activeExportScheduleIds, hasActiveWholesaleOrders]);

  useEffect(() => {
    if (
      deliveryRunScheduleId &&
      !activeExportScheduleIds.has(deliveryRunScheduleId)
    ) {
      setDeliveryRunScheduleId("");
    }
  }, [deliveryRunScheduleId, activeExportScheduleIds]);

  const grouped = useMemo((): LocationGroup[] => {
    const filteredOrders = displayOrders.filter((o) => {
      if (!matchesOrderSearch(o, orderSearch)) return false;
      const anyO = o as any;
      const isArchived = String(o.status || "").toUpperCase() === "DELIVERED";

      if (orderView === "active" && isArchived) {
        return false;
      }

      if (orderView === "archive" && !isArchived) {
        return false;
      }

      if (
        purchaseTypeFilter !== "ALL" &&
        (purchaseTypeFilter === "POS" ? !o.posRequestId : String(o.pricingTier || "RETAIL").toUpperCase() !== purchaseTypeFilter)
      ) {
        return false;
      }

      if (filterLocationId && anyO.dropoffLocationId !== filterLocationId) {
        return false;
      }

      if (filterScheduleId && anyO.deliveryScheduleId !== filterScheduleId) {
        return false;
      }

      return true;
    });

    const byLocation = new Map<string, LocationGroup>();

    for (const order of filteredOrders) {
      const anyO = order as any;
      const isWholesale =
        String(order.pricingTier || "").toUpperCase() === "WHOLESALE";
      const locId =
        anyO.dropoffLocationId || (isWholesale ? "wholesale" : "unknown");
      const locName =
        anyO.dropoffLocation?.name ||
        (isWholesale ? "Wholesale Business Orders" : "Unknown Location");
      const schedId = anyO.deliveryScheduleId || null;

      if (!byLocation.has(locId)) {
        byLocation.set(locId, {
          locationId: locId,
          locationName: locName,
          schedules: new Map(),
          unscheduled: [],
        });
      }

      const locGroup = byLocation.get(locId)!;

      if (!schedId) {
        locGroup.unscheduled.push(order);
      } else {
        if (!locGroup.schedules.has(schedId)) {
          const sched = schedules.find((s) => s.id === schedId) || null;
          locGroup.schedules.set(schedId, {
            scheduleId: schedId,
            schedule: sched,
            orders: [],
          });
        }

        locGroup.schedules.get(schedId)!.orders.push(order);
      }
    }

    return Array.from(byLocation.values()).sort((a, b) =>
      a.locationName.localeCompare(b.locationName),
    );
  }, [
    displayOrders,
    orderSearch,
    schedules,
    filterLocationId,
    filterScheduleId,
    orderView,
    purchaseTypeFilter,
  ]);

  const visibleOrderSummary = useMemo(() => {
    const visibleOrders = grouped.flatMap((locGroup) => [
      ...locGroup.unscheduled,
      ...Array.from(locGroup.schedules.values()).flatMap((g) => g.orders),
    ]);

    const total = visibleOrders.reduce(
      (sum, order) => sum + Number(order.posReversedAt ? 0 : order.total || 0),
      0,
    );

    return {
      count: visibleOrders.length,
      total,
      average: visibleOrders.length ? total / visibleOrders.length : 0,
    };
  }, [grouped]);

  const allOrderSummary = useMemo(() => {
    const total = displayOrders.reduce(
      (sum, order) => sum + Number(order.posReversedAt ? 0 : order.total || 0),
      0,
    );

    return {
      count: displayOrders.length,
      total,
    };
  }, [displayOrders]);

  function openOrderEditor(order: AdminOrder | null) {
    setEditingOrder(order);
    setRemovedStockAction(undefined);
    setCreateOrderDiscountPercent(Number((order as any)?.orderDiscountPercent || 0));
    setCreateCustomerName(order?.customerName || "");
    setCreateCustomerPhone(order?.customerPhone || "");
    setCreateCustomerEmail(order?.customerEmail || "");
    setCreateBusinessName(order?.businessName || "");
    setCreateRequestedDeliveryDate(
      order?.requestedDeliveryDate
        ? dayjs(order.requestedDeliveryDate).format("YYYY-MM-DD")
        : "",
    );
    setCreatePersonalAddress(order?.personalAddress || "");
    setCreatePricingTier(
      String(order?.pricingTier || "RETAIL").toUpperCase() === "WHOLESALE"
        ? "WHOLESALE"
        : "RETAIL",
    );
    setCreateDropoffLocationId(order?.dropoffLocationId || "");
    setCreateDeliveryScheduleId(order?.deliveryScheduleId || "");
    setCreateNotes(order?.notes || "");
    setCreateWhatsAppConsent(Boolean(order?.whatsAppConsent));
    setCreateItems(
      order?.items?.length
        ? order.items.map((item) => ({
            productDiscountPercent: Number((item as any).productDiscountPercent || 0),
            productId: String(item.productId || ""),
            qty: Math.max(1, Number(item.qty || 1)),
          }))
        : [{ productId: "", qty: 1 }],
    );
    setCreateOrderOpen(true);
  }

  function closeOrderEditor() {
    setCreateOrderOpen(false);
    setEditingOrder(null);
  }

  async function reversePosSale() {
    if (!reversingOrder || !reversalReason.trim()) {
      message.error("Enter a reason for reversing this sale");
      return;
    }
    setSavingReversal(true);
    try {
      const { data } = await api.post(`/api/admin/pos/sales/${reversingOrder.id}/reverse`, { reason: reversalReason.trim() });
      setDisplayOrders(previous => previous.map(order => order.id === data.sale.id ? { ...order, ...data.sale } : order));
      setReversingOrder(null);
      setReversalReason("");
      message.success("POS sale reversed and stock restored. Reason saved in the audit log.");
      onReload();
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Could not reverse this sale. Retry to confirm its status.");
    } finally {
      setSavingReversal(false);
    }
  }

  async function handleDelete(orderId: string, orderNo: string, previousSelection?: string[]) {
    try {
      const { data } = await api.get(`/api/admin/orders/${orderId}/deletion-preview`);
      setDeletingOrder({ ...data, id: orderId, orderNo });
      setReturnItemIds(data.items.filter((item: any) => item.canReturn && (!previousSelection || previousSelection.includes(item.id))).map((item: any) => item.id));
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Could not load stock returns");
    }
  }

  async function confirmDelete() {
    if (!deletingOrder || deleting) return;
    const { id: orderId, orderNo } = deletingOrder;
    setDeleting(true);
    try {
      await api.delete(`/api/admin/orders/${orderId}`, { data: {
        returnItemIds,
        expectedUpdatedAt: deletingOrder.expectedUpdatedAt,
        expectedStock: Object.fromEntries(deletingOrder.items.map(item => [item.productId, item.stockQty])),
      } });
      setDeletingOrder(null);

      message.success(`Order ${orderNo} deleted`);

      setDisplayOrders((prev) =>
        prev.filter((o) => String(o.id) !== String(orderId)),
      );

      setExpandedRowKeys((prev) =>
        prev.filter((k) => String(k) !== String(orderId)),
      );

      setSelectedRowKeys((prev) =>
        prev.filter((k) => String(k) !== String(orderId)),
      );

      onReload();
    } catch (e: any) {
      message.error(e?.response?.data?.error || "Failed to delete order");
      if (e?.response?.status === 409) await handleDelete(orderId, orderNo, returnItemIds);
    } finally { setDeleting(false); }
  }

  function downloadDeliveryNote(order: AdminOrder) {
    window.open(
      `${API_BASE}/api/admin/orders/${order.id}/delivery-note.pdf`,
      "_blank",
    );
  }

  async function handleStatusUpdate(orderId: string, status: string) {
    try {
      const res = await api.put(`/api/admin/orders/${orderId}/status`, {
        status,
        sendWhatsApp,
      });

      setDisplayOrders((prev) =>
        prev.map((o) =>
          String(o.id) === String(orderId) ? ({ ...o, status } as any) : o,
        ),
      );

      if (status === "DELIVERED") {
        setSelectedRowKeys((current) =>
          current.filter((key) => String(key) !== String(orderId)),
        );
        setExpandedRowKeys((current) =>
          current.filter((key) => String(key) !== String(orderId)),
        );
      }

      message.success(
        status === "DELIVERED"
          ? "Order marked delivered and moved to Archive"
          : "Status updated",
      );
      onReload();
      if (sendWhatsApp && status === "DELIVERED" && res.data?.whatsapp?.sent === false) {
        message.warning(
          res.data.whatsapp.reason === "consent_not_granted"
            ? "WhatsApp was not sent because the customer has not consented"
            : res.data.whatsapp.reason === "not_configured"
            ? "WhatsApp is not configured on the server"
            : "Status updated, but the WhatsApp message could not be sent",
        );
      }
    } catch (e: any) {
      message.error(e?.response?.data?.error || "Status update failed");
    }
  }

  function openWasteModal(order: AdminOrder, item: AdminOrderItem) {
    setWasteOrder(order);
    setWasteItem(item);
    setWasteQty(1);
    setWasteModalOpen(true);
  }

  async function confirmWasteOrderItem() {
    if (!wasteOrder || !wasteItem) return;

    const maxQty = Math.max(1, Number((wasteItem as any).qty || 1));
    const cleanQty = Math.min(Math.max(1, Number(wasteQty || 1)), maxQty);

    setSavingWaste(true);

    try {
      const res = await api.post(
        `/api/admin/orders/${wasteOrder.id}/items/${wasteItem.id}/waste`,
        {
          qtyWasted: cleanQty,
          notes: "Wasted from orders screen",
        },
      );

      const updated = res.data?.order as AdminOrder;

      setDisplayOrders((prev) =>
        prev.map((o) =>
          String(o.id) === String(updated.id)
            ? updated
            : o,
        ),
      );

      message.success("Waste recorded and order updated");

      setWasteModalOpen(false);
      setWasteOrder(null);
      setWasteItem(null);
      setWasteQty(1);

      onReload();
    } catch (e: any) {
      message.error(e?.response?.data?.error || "Failed to waste product");
    } finally {
      setSavingWaste(false);
    }
  }

  function openAmendModal(order: AdminOrder, item: AdminOrderItem) {
    setAmendOrder(order);
    setAmendItem(item);
    setAmendQty(Math.max(0, Math.round(Number((item as any).qty || 0))));
    setAmendReason("");
    setAmendStockAction("UNAVAILABLE");
  }

  async function confirmAmendOrderItem() {
    if (!amendOrder || !amendItem) return;

    const currentQty = Math.max(
      0,
      Math.round(Number((amendItem as any).qty || 0)),
    );
    const cleanQty = Math.max(0, Math.round(Number(amendQty || 0)));

    if (cleanQty > currentQty) {
      message.error(`Quantity can only be reduced from ${currentQty}`);
      return;
    }

    setSavingAmend(true);

    try {
      const res = await api.put(
        `/api/admin/orders/${amendOrder.id}/items/${amendItem.id}`,
        { qty: cleanQty, notes: amendReason.trim(), removedStockAction: needsStockChoice(amendOrder) ? amendStockAction : "UNAVAILABLE" },
      );
      const updated = res.data?.order as AdminOrder;

      setDisplayOrders((prev) =>
        prev.map((order) =>
          String(order.id) === String(updated.id)
            ? updated
            : order,
        ),
      );

      syncPackingOrder(updated);
      message.success(
        !needsStockChoice(amendOrder) ? "Order quantity updated" : amendStockAction === "UNAVAILABLE" ? "Order updated without returning unavailable packs to stock" : "Order quantity amended; removed reserved packs returned to stock",
      );
      setAmendOrder(null);
      setAmendItem(null);
      setAmendReason("");
      onReload();
    } catch (e: any) {
      message.error(e?.response?.data?.error || "Failed to amend order item");
    } finally {
      setSavingAmend(false);
    }
  }

  function syncPackingOrder(updated: AdminOrder) {
    if (!packingOrder || packingOrder.id !== updated.id) return;
    const defaults: Record<string, PackingStateItem> = {};
    for (const item of updated.items || []) {
      defaults[item.id] = {
        itemId: item.id,
        packed: isKgItem(item) && parseExistingWeights(item).every(w => Number(w.value) > 0),
        weights: isKgItem(item) ? parseExistingWeights(item) : [],
      };
    }
    setPackingItems(previous => reconcilePackingDraft(packingOrder.items, updated.items, previous, defaults));
    setPackingOrder(updated);
  }

  function openPacking(order: AdminOrder) {
    setPackingShortages([]);
    const state: Record<string, PackingStateItem> = {};

    for (const item of order.items || []) {
      state[item.id] = {
        itemId: item.id,
        packed: isKgItem(item) && parseExistingWeights(item).every(w => Number(w.value) > 0),
        weights: isKgItem(item) ? parseExistingWeights(item as any) : [],
      };
    }

    setPackingOrder(order);
    setPackingItems(state);
    setPackingBagCount(
      Number(order.bagCount) > 0 ? Number(order.bagCount) : null,
    );
  }

  function getPackingValidation(order: AdminOrder | null) {
    if (!order) {
      return { missing: [], ok: false };
    }

    const missing: string[] = [];

    if (!packingBagCount || packingBagCount < 1) {
      missing.push("Number of bags is required");
    }

    for (const item of order.items || []) {
      const state = packingItems[item.id];
      const name = String((item as any).productName || "Item");

      if (!state?.packed) {
        missing.push(`${name}: packed not ticked`);
        continue;
      }

      if (isKgItem(item)) {
        const qty = Math.max(0, Math.round(Number((item as any).qty || 0)));
        const weights = state.weights || [];

        if (weights.length !== qty) {
          missing.push(`${name}: ${qty} weights required`);
          continue;
        }

        const hasMissingWeight = weights.some((w) => {
          const normalized = normalizeWeightToKg(w.value, w.unit);
          return normalized === null || normalized <= 0;
        });

        if (hasMissingWeight) {
          missing.push(`${name}: one or more weights missing`);
        }
      }
    }

    return {
      missing,
      ok: missing.length === 0,
    };
  }

  async function savePacking() {
    const validation = getPackingValidation(packingOrder);

    if (!validation.ok) {
      message.warning(
        "Please complete all per-pack weights and packing checkboxes.",
      );
      return;
    }

    setPackingInitialsOpen(true);
  }

  async function confirmSavePacking() {
    if (!packingOrder) return;

    const initials = packerInitials.trim().toUpperCase();

    if (!initials) {
      message.error("Enter packer initials");
      return;
    }

    if (!packingBagCount || packingBagCount < 1) {
      message.error("Enter the number of bags");
      return;
    }

    const validation = getPackingValidation(packingOrder);

    if (!validation.ok) {
      message.warning(
        "Please complete all per-pack weights and packing checkboxes.",
      );
      setPackingInitialsOpen(false);
      return;
    }

    setPackingShortages([]);
    setSavingPacking(true);

    try {
      const itemsPayload = (packingOrder.items || []).map((item) => {
        const state = packingItems[item.id];

        return {
          itemId: item.id,
          packed: !!state?.packed,
          weights: isKgItem(item)
            ? (state?.weights || []).map((w) => ({
              value: w.value ?? 0,
              unit: w.unit,
            }))
            : [],
        };
      });

      const res = await api.put(`/api/admin/orders/${packingOrder.id}/pack`, {
        items: itemsPayload,
        packerInitials: initials,
        bagCount: packingBagCount,
        sendWhatsApp,
      });

      const updated = res.data?.order as AdminOrder;

      setDisplayOrders((prev) =>
        prev.map((o) =>
          String(o.id) === String(updated.id)
            ? updated
            : o,
        ),
      );

      message.success("Order packed and moved to Out for Delivery");
      if (sendWhatsApp && res.data?.whatsapp?.sent === false) {
        message.warning(
          res.data.whatsapp.reason === "consent_not_granted"
            ? "WhatsApp was not sent because the customer has not consented"
            : res.data.whatsapp.reason === "not_configured"
            ? "WhatsApp is not configured on the server"
            : "Order packed, but the WhatsApp message could not be sent",
        );
      }

      setPackingInitialsOpen(false);
      setPackerInitials("");
      setPackingBagCount(null);
      setPackingOrder(null);
      setPackingItems({});

      onReload();
    } catch (e: any) {
      setPackingInitialsOpen(false);
      const shortages = e?.response?.data?.shortages;
      if (Array.isArray(shortages) && shortages.length) {
        setPackingShortages(shortages);
      } else {
        message.error(e?.response?.data?.error || "Failed to save packing");
      }
    } finally {
      setSavingPacking(false);
    }
  }

  async function applyBulkStatus() {
    if (selectedRowKeys.length === 0) {
      message.warning("Select at least one order");
      return;
    }

    setBulkLoading(true);

    try {
      const res = await api.put("/api/admin/orders/status/bulk", {
        ids: selectedRowKeys.map(String),
        status: bulkStatus,
        sendWhatsApp,
      });

      setDisplayOrders((prev) =>
        prev.map((o) =>
          selectedRowKeys.includes(o.id)
            ? ({ ...o, status: bulkStatus } as any)
            : o,
        ),
      );

      if (bulkStatus === "DELIVERED") {
        setExpandedRowKeys((current) =>
          current.filter((key) => !selectedRowKeys.includes(key)),
        );
      }

      message.success(
        bulkStatus === "DELIVERED"
          ? `Marked ${selectedRowKeys.length} order(s) delivered and moved to Archive`
          : `Updated ${selectedRowKeys.length} order(s)`,
      );
      const failedMessages = (res.data?.whatsappResults || []).filter(
        (result: any) => result?.whatsapp?.sent === false,
      );
      if (failedMessages.length) {
        message.warning(
          `${failedMessages.length} WhatsApp message(s) could not be sent`,
        );
      }
      setSelectedRowKeys([]);
      setBulkOpen(false);
      onReload();
    } catch (e: any) {
      message.error(e?.response?.data?.error || "Order status update failed");
    } finally {
      setBulkLoading(false);
    }
  }

  async function markSelectedDelivered() {
    if (selectedRowKeys.length === 0) {
      message.warning("Select at least one order");
      return;
    }

    setBulkStatus("DELIVERED");
    setBulkLoading(true);

    try {
      const res = await api.put("/api/admin/orders/status/bulk", {
        ids: selectedRowKeys.map(String),
        status: "DELIVERED",
        sendWhatsApp,
      });

      setDisplayOrders((prev) =>
        prev.map((o) =>
          selectedRowKeys.includes(o.id)
            ? ({ ...o, status: "DELIVERED" } as any)
            : o,
        ),
      );

      message.success(
        `Marked ${selectedRowKeys.length} order(s) delivered and moved to archive`,
      );
      const failedMessages = (res.data?.whatsappResults || []).filter(
        (result: any) => result?.whatsapp?.sent === false,
      );
      if (failedMessages.length) {
        message.warning(
          `${failedMessages.length} WhatsApp message(s) could not be sent`,
        );
      }
      setSelectedRowKeys([]);
      setExpandedRowKeys((current) =>
        current.filter((key) => !selectedRowKeys.includes(key)),
      );
      onReload();
    } catch (e: any) {
      message.error(e?.response?.data?.error || "Status update failed");
    } finally {
      setBulkLoading(false);
    }
  }

  async function createAdminOrder() {
    const validItems = createItems
      .filter((x) => x.productId && Number(x.qty || 0) > 0)
      .map((x) => ({
        productId: x.productId,
        qty: Number(x.qty || 1),
        productDiscountPercent: x.productDiscountPercent,
      }));

    if (!createCustomerName.trim()) {
      message.error("Enter customer name");
      return;
    }

    if (!createCustomerPhone.trim()) {
      message.error("Enter customer phone");
      return;
    }

    if (!validItems.length) {
      message.error("Add at least one product");
      return;
    }

    if (new Set(validItems.map(item => item.productId)).size !== validItems.length) {
      message.error("Add each product only once and adjust its quantity");
      return;
    }
    if (reducedOrderItems.length && needsStockChoice(editingOrder) && !removedStockAction) {
      message.error("Choose whether the removed packs are unavailable or can be returned to stock.");
      return;
    }
    if ([createOrderDiscountPercent, ...validItems.map(item => item.productDiscountPercent ?? 0)].some(value => !Number.isFinite(value) || value < 0 || value > 100)) {
      message.error("Discounts must be between 0 and 100 percent");
      return;
    }
    setSavingCreateOrder(true);

    try {
      const payload = {
        expectedUpdatedAt: editingOrder?.updatedAt,
        removedStockAction: reducedOrderItems.length ? (needsStockChoice(editingOrder) ? removedStockAction : "UNAVAILABLE") : undefined,
        customerName: createCustomerName.trim(),
        customerPhone: createCustomerPhone.trim(),
        customerEmail: createCustomerEmail.trim(),
        businessName: createBusinessName.trim(),
        requestedDeliveryDate: createRequestedDeliveryDate,
        pricingTier: createPricingTier,
        dropoffLocationId: createDropoffLocationId,
        deliveryScheduleId: createDeliveryScheduleId,
        personalAddress: createPersonalAddress.trim(),
        notes: createNotes.trim(),
        whatsAppConsent: createWhatsAppConsent,
        orderDiscountPercent: createOrderDiscountPercent,
        items: validItems,
      };
      const res = editingOrder
        ? await api.put(`/api/admin/orders/${editingOrder.id}`, payload)
        : await api.post("/api/admin/orders", payload);

      message.success(editingOrder ? "Order updated" : "Order created");

      if (editingOrder && res.data?.order) {
        const updated = res.data.order as AdminOrder;
        syncPackingOrder(updated);
        setDisplayOrders((prev) =>
          prev.map((order) => (order.id === updated.id ? updated : order)),
        );
      }

      closeOrderEditor();
      setCreateCustomerName("");
      setCreateCustomerPhone("");
      setCreateCustomerEmail("");
      setCreateBusinessName("");
      setCreateRequestedDeliveryDate("");
      setCreatePersonalAddress("");
      setCreatePricingTier("RETAIL");
      setCreateDropoffLocationId("");
      setCreateDeliveryScheduleId("");
      setCreateNotes("");
      setCreateItems([{ productId: "", qty: 1 }]);

      onReload();
    } catch (e: any) {
      if (editingOrder && e?.response?.status === 409) onReload();
      message.error(
        e?.response?.data?.error ||
          (editingOrder ? "Failed to update order" : "Failed to create order"),
      );
    } finally {
      setSavingCreateOrder(false);
    }
  }

  async function exportPackingList() {
    const selectedIds = new Set(selectedRowKeys.map(String));
    const exportingSelection = selectedIds.size > 0;
    const ordersToExport = displayOrders.filter((o) => {
      if (String(o.status || "").toUpperCase() === "DELIVERED") {
        return false;
      }

      if (exportingSelection) {
        return selectedIds.has(String(o.id));
      }

      const wholesale = isWholesaleOrder(o);

      if (packingScheduleId === WHOLESALE_PACKING_FILTER) {
        return wholesale;
      }

      if (packingScheduleId) {
        return (
          !wholesale &&
          String((o as any).deliveryScheduleId || "") === packingScheduleId
        );
      }

      if (
        !wholesale &&
        currentWindowId &&
        String((o as any).windowId || "") !== currentWindowId
      ) {
        return false;
      }

      return true;
    });

    const targetSchedule =
      packingScheduleId && packingScheduleId !== WHOLESALE_PACKING_FILTER
        ? schedules.find((s) => s.id === packingScheduleId)
        : null;

    if (!ordersToExport.length) {
      message.warning("No orders to export");
      return;
    }

    const productSet = new Set<string>();

    for (const o of ordersToExport) {
      for (const it of o.items || []) {
        const name = itemProductLabel(it).trim();
        if (name) productSet.add(name);
      }
    }

    const productNames = Array.from(productSet).sort((a, b) =>
      a.localeCompare(b),
    );

    const headers = [
      "Customer / Company",
      "Phone",
      "Order No",
      ...productNames,
    ];
    const rows: any[][] = [];
    const totals: Record<string, number> = {};

    for (const p of productNames) {
      totals[p] = 0;
    }

    for (const o of ordersToExport) {
      const row: any[] = [
        orderDisplayName(o),
        o.customerPhone ?? "",
        o.orderNo ?? "",
      ];

      const qtyByProduct: Record<string, number> = {};

      for (const it of o.items || []) {
        const name = itemProductLabel(it).trim();
        if (!name) continue;

        const qty = Number((it as any).qty || 0);

        qtyByProduct[name] =
          (qtyByProduct[name] || 0) + (Number.isFinite(qty) ? qty : 0);
      }

      for (const p of productNames) {
        const q = qtyByProduct[p] || 0;
        row.push(q);
        totals[p] += q;
      }

      rows.push(row);
    }

    const totalsRow = [
      "TOTALS",
      "",
      "",
      ...productNames.map((p) => totals[p] || 0),
    ];

    const aoa = [headers, ...rows, [], totalsRow];
    const columns = [
      { width: 22 },
      { width: 16 },
      { width: 18 },
      ...productNames.map((p) => ({
        width: Math.max(12, Math.min(32, p.length + 2)),
      })),
    ];

    const label = exportingSelection
      ? `selected_${dayjs().format("YYYY-MM-DD")}`
      : packingScheduleId === WHOLESALE_PACKING_FILTER
        ? `wholesale_${dayjs().format("YYYY-MM-DD")}`
        : targetSchedule
          ? `${targetSchedule.dropoffLocation.name}_cutoff-${fmtDate(targetSchedule.cutoffDate)}_delivery-${fmtDate(targetSchedule.deliveryDate)}`
              .replace(/\s+/g, "-")
              .replace(/,/g, "")
          : `all_${dayjs().format("YYYY-MM-DD")}`;

    try {
      await writeXlsxFile(aoa, {
        sheet: "Packing List",
        columns,
      }).toFile(`packing-list_${label}.xlsx`);

      message.success(`Exported ${ordersToExport.length} orders`);
      setPackingOpen(false);
    } catch (error) {
      console.error("Packing list export failed:", error);
      message.error("Could not generate the Excel packing list");
    }
  }

  async function exportDeliveryList() {
    const selectedIds = new Set(selectedRowKeys.map(String));
    const exportingSelection = selectedIds.size > 0;
    const selectedWindow = windows.find(
      (window) => window.id === selectedDeliveryRunWindowId,
    );
    const ordersToExport = displayOrders.filter((o) => {
      if (o.posReversedAt) return false;
      if (exportingSelection) {
        return selectedIds.has(String(o.id));
      }

      if (
        deliveryRunPurchaseType !== "ALL" &&
        String(o.pricingTier || "RETAIL").toUpperCase() !==
          deliveryRunPurchaseType
      ) {
        return false;
      }

      if (selectedDeliveryRunWindowId) {
        if (!orderBelongsToWindow(o, selectedWindow)) {
          return false;
        }
      }

      if (deliveryRunLocationId) {
        if (
          String((o as any).dropoffLocationId || "") !== deliveryRunLocationId
        ) {
          return false;
        }
      }

      if (deliveryRunScheduleId) {
        if (
          String((o as any).deliveryScheduleId || "") !== deliveryRunScheduleId
        ) {
          return false;
        }
      }

      return String(o.status || "").toUpperCase() !== "DELIVERED";
    });

    const targetSchedule = deliveryRunScheduleId
      ? schedules.find((s) => s.id === deliveryRunScheduleId)
      : null;

    if (!ordersToExport.length) {
      message.warning("No active orders to export");
      return;
    }

    const headers = [
      "Customer / Company", "Phone", "Address", "Order No", "Location",
      "No. of Bags", "Pre-discount Total", "Discount", "Discount %",
      "Discount Code", "Total After Discount",
    ];
    let grandTotal = 0;
    let totalBags = 0;
    const rows = ordersToExport.map(order => {
      const subtotal = Number(order.subtotal || 0);
      const discount = Number(order.discountTotal || 0);
      const total = Number(order.total || 0);
      const bags = Number(order.bagCount || 0);
      grandTotal += total;
      totalBags += bags;
      return [orderDisplayName(order), order.customerPhone ?? "", orderAddress(order),
        order.orderNo ?? "", orderLocationName(order), bags || "", subtotal,
        discount, subtotal > 0 ? discount / subtotal : 0, order.discountCode || "", total];
    });
    const totalsRow = ["TOTALS", "", "", "", "", totalBags, "", "", "", "", grandTotal];
    const columns = [
      { width: 24 }, { width: 16 }, { width: 32 }, { width: 18 }, { width: 18 },
      { width: 14 }, { width: 18 }, { width: 14 }, { width: 12, format: "0.0%" },
      { width: 16 }, { width: 14 },
    ];

    const label = exportingSelection
      ? `selected_${dayjs().format("YYYY-MM-DD")}`
      : targetSchedule
      ? `${targetSchedule.dropoffLocation.name}_delivery-${fmtDate(targetSchedule.deliveryDate)}`
          .replace(/\s+/g, "-")
          .replace(/,/g, "")
      : `delivery-list_${dayjs().format("YYYY-MM-DD")}`;

    try {
      await writeXlsxFile([headers, ...rows, [], totalsRow], {
        sheet: "Delivery List",
        columns,
      }).toFile(`delivery-list_${label}.xlsx`);
      message.success(
        `Exported ${ordersToExport.length}${exportingSelection ? " selected" : " active"} orders`,
      );
    } catch (error) {
      console.error("Delivery list export failed:", error);
      message.error("Could not generate the Excel delivery list");
    }
  }

  function exportDeliveryRunPdf() {
    const params = new URLSearchParams();
    const selectedIds = selectedRowKeys.map(String);

    if (selectedIds.length > 100) {
      message.warning("Select no more than 100 orders for one PDF export");
      return;
    }

    if (selectedIds.length) {
      params.set("ids", selectedIds.join(","));
    } else {
      if (selectedDeliveryRunWindowId) {
        params.set("windowId", selectedDeliveryRunWindowId);
      }
      if (deliveryRunLocationId) params.set("locationId", deliveryRunLocationId);
      if (deliveryRunScheduleId) params.set("scheduleId", deliveryRunScheduleId);
      if (deliveryRunPurchaseType !== "ALL") {
        params.set("purchaseType", deliveryRunPurchaseType);
      }
    }

    window.open(
      `${API_BASE}/api/admin/orders/delivery-run.pdf?${params.toString()}`,
      "_blank",
    );

    setDeliveryRunOpen(false);
  }

  const moreMenuItems: MenuProps["items"] = [
    {
      key: "create-order",
      label: "Create order",
      icon: <PlusOutlined />,
      onClick: () => openOrderEditor(null),
    },
    {
      key: "bulk",
      label: "Order status",
      icon: <SettingOutlined />,
      onClick: () => setBulkOpen(true),
    },
    {
      key: "packing",
      label: "Packing list",
      icon: <DownloadOutlined />,
      onClick: () => setPackingOpen(true),
    },
    {
      key: "delivery-run-pdf",
      label: "Delivery notes PDF",
      icon: <FilePdfOutlined />,
      onClick: () => setDeliveryRunOpen(true),
    },
  ];

  const collapseItems = useMemo(() => {
    return grouped.map((locGroup) => {
      const scheduleEntries = Array.from(locGroup.schedules.values()).sort(
        (a, b) => {
          const dateA = a.schedule?.cutoffDate ?? "";
          const dateB = b.schedule?.cutoffDate ?? "";
          if (orderView === "archive") return dateB.localeCompare(dateA);
          return dateA.localeCompare(dateB);
        },
      );

      const locationChildren = [
        ...scheduleEntries.map((schedGroup) => {
          const sched = schedGroup.schedule;

          const panelLabel = sched
            ? `Cutoff: ${fmtDate(sched.cutoffDate)} → Delivery: ${fmtDate(sched.deliveryDate)}`
            : "Unknown schedule";

          const orderTotal = schedGroup.orders.reduce(
            (s, o) => s + Number(o.posReversedAt ? 0 : o.total || 0),
            0,
          );

          return {
            key: schedGroup.scheduleId,
            label: (
              <div
                style={{
                  display: "flex",
                  gap: 10,
                  alignItems: "center",
                  flexWrap: "wrap" as const,
                }}
              >
                <Text strong>{panelLabel}</Text>
                <Tag color="blue">{schedGroup.orders.length} orders</Tag>
                <Tag color="green">{money(orderTotal)}</Tag>
              </div>
            ),
            children: (
              <OrderTable
                orders={schedGroup.orders}
                isMobile={isMobile}
                expandedRowKeys={expandedRowKeys}
                onExpandedRowKeysChange={setExpandedRowKeys}
                onStatusUpdate={handleStatusUpdate}
                onDelete={handleDelete}
                onDownloadDeliveryNote={downloadDeliveryNote}
                selectedRowKeys={selectedRowKeys}
                onSelectedRowKeysChange={setSelectedRowKeys}
                onOpenPacking={openPacking}
                onEdit={openOrderEditor}
                onOpenWaste={openWasteModal}
                onOpenAmend={openAmendModal}
                onReversePos={canReversePos ? order => { setReversingOrder(order); setReversalReason(""); } : undefined}
              />
            ),
          };
        }),
        ...(locGroup.unscheduled.length > 0
          ? [
            {
              key: `${locGroup.locationId}__unscheduled`,
              label: (
                <div
                  style={{ display: "flex", gap: 10, alignItems: "center" }}
                >
                  <Text strong>Unscheduled</Text>
                  <Tag color="orange">
                    {locGroup.unscheduled.length} orders
                  </Tag>
                </div>
              ),
              children: (
                <OrderTable
                  orders={locGroup.unscheduled}
                  isMobile={isMobile}
                  expandedRowKeys={expandedRowKeys}
                  onExpandedRowKeysChange={setExpandedRowKeys}
                  onStatusUpdate={handleStatusUpdate}
                  onDelete={handleDelete}
                  onDownloadDeliveryNote={downloadDeliveryNote}
                  selectedRowKeys={selectedRowKeys}
                  onSelectedRowKeysChange={setSelectedRowKeys}
                  onOpenPacking={openPacking}
                  onEdit={openOrderEditor}
                  onOpenWaste={openWasteModal}
                  onOpenAmend={openAmendModal}
                onReversePos={canReversePos ? order => { setReversingOrder(order); setReversalReason(""); } : undefined}
                />
              ),
            },
          ]
          : []),
      ];

      const totalOrders =
        locGroup.unscheduled.length +
        Array.from(locGroup.schedules.values()).reduce(
          (s, g) => s + g.orders.length,
          0,
        );

      return {
        key: locGroup.locationId,
        label: (
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <Text strong style={{ fontSize: 15 }}>
              {locGroup.locationName}
            </Text>
            <Tag color="blue">{totalOrders} orders</Tag>
          </div>
        ),
        children:
          locationChildren.length > 0 ? (
            <Collapse
              key={`${orderView}-${locGroup.locationId}`}
              size="small"
              items={locationChildren}
              defaultActiveKey={locationChildren.map((c) => c.key)}
            />
          ) : (
            <Empty
              description="No orders"
              image={Empty.PRESENTED_IMAGE_SIMPLE}
            />
          ),
      };
    });
  }, [grouped, isMobile, expandedRowKeys, selectedRowKeys, sendWhatsApp, orderView]);

  const packingValidation = getPackingValidation(packingOrder);

  return (
    <Card loading={loading} styles={{ body: { padding: isMobile ? 8 : 16 } }}>
      {!isMobile ? (
        <div style={{ display: "grid", gap: 16, marginBottom: 16 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 12,
              alignItems: "center",
            }}
          >
            <Title level={4} style={{ margin: 0 }}>
              {orderView === "archive" ? "Order Archive" : "Orders"}
            </Title>

            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => openOrderEditor(null)}
            >
              Create Order
            </Button>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <Space wrap>
              <Segmented
                value={orderView}
                onChange={(v) => {
                  setOrderView(v as "active" | "archive");
                  setSelectedRowKeys([]);
                  setExpandedRowKeys([]);
                }}
                options={[
                  { label: "Active", value: "active" },
                  { label: "Archive", value: "archive" },
                ]}
              />

              <Select
                aria-label="Filter orders by purchase type"
                style={{ width: 170 }}
                value={purchaseTypeFilter}
                onChange={(value) => {
                  setPurchaseTypeFilter(value);
                  setSelectedRowKeys([]);
                  setExpandedRowKeys([]);
                }}
                options={[
                  { value: "ALL", label: "All purchases" },
                  { value: "POS", label: "POS only" },
                  { value: "RETAIL", label: "Retail only" },
                  { value: "WHOLESALE", label: "Wholesale only" },
                ]}
              />

              <Select
                allowClear
                placeholder="Filter by location"
                style={{ width: 200 }}
                value={filterLocationId || undefined}
                onChange={(v) => {
                  setFilterLocationId(v || "");
                  setFilterScheduleId("");
                  setSelectedRowKeys([]);
                }}
                options={locationOptions}
              />

              <Select
                allowClear
                placeholder="Filter by schedule"
                style={{ width: 360 }}
                value={filterScheduleId || undefined}
                onChange={(v) => {
                  setFilterScheduleId(v || "");
                  setSelectedRowKeys([]);
                }}
                options={scheduleOptionsForFilter}
              />

              <Button onClick={onReload}>Refresh</Button>
            </Space>

            <Divider style={{ margin: 0 }} />

            <div
              style={{
                display: "grid",
                gap: 14,
                width: "100%",
              }}
            >
              <Card size="small">
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "140px minmax(180px, 220px) auto auto auto",
                    gap: 12,
                    alignItems: "center",
                  }}
                >
                  <Tag
                    color="purple"
                    style={{ margin: 0, justifySelf: "start" }}
                  >
                    Order status
                  </Tag>

                  <Select
                    value={bulkStatus}
                    onChange={setBulkStatus}
                    style={{ width: "100%" }}
                    options={STATUS_OPTIONS}
                  />

                  <div
                    style={{ display: "flex", alignItems: "center", gap: 8 }}
                  >
                    <Text>Send WhatsApp</Text>
                    <Switch checked={sendWhatsApp} onChange={setSendWhatsApp} />
                  </div>

                  <Button
                    type="primary"
                    onClick={applyBulkStatus}
                    loading={bulkLoading}
                    disabled={selectedRowKeys.length === 0}
                    style={{ justifySelf: "start" }}
                  >
                    Apply to selected ({selectedRowKeys.length})
                  </Button>

                  <Button
                    onClick={markSelectedDelivered}
                    loading={bulkLoading}
                    disabled={selectedRowKeys.length === 0}
                    style={{ justifySelf: "start" }}
                  >
                    Mark selected delivered
                  </Button>
                </div>
              </Card>

              <Card size="small">
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "140px minmax(260px, 320px) auto",
                    gap: 12,
                    alignItems: "center",
                  }}
                >
                  <Tag
                    color="green"
                    style={{ margin: 0, justifySelf: "start" }}
                  >
                    Packing list
                  </Tag>

                  <Select
                    allowClear
                    placeholder="All schedules"
                    style={{ width: "100%" }}
                    value={packingScheduleId || undefined}
                    onChange={(v) => setPackingScheduleId(v || "")}
                    options={packingScheduleOptions}
                    disabled={selectedRowKeys.length > 0}
                  />

                  <Button
                    onClick={exportPackingList}
                    icon={<DownloadOutlined />}
                    disabled={!displayOrders.length}
                    style={{ justifySelf: "start" }}
                  >
                    {selectedRowKeys.length
                      ? `Export ${selectedRowKeys.length} selected`
                      : "Export Excel"}
                  </Button>
                </div>
              </Card>

              <Card size="small">
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 12,
                    alignItems: "center",
                  }}
                >
	                  <Tag color="blue" style={{ margin: 0, justifySelf: "start" }}>
	                    Delivery notes PDF
	                  </Tag>

                  <Select
                    aria-label="Filter delivery exports by purchase type"
                    style={{ width: 180 }}
                    value={deliveryRunPurchaseType}
                    disabled={selectedRowKeys.length > 0}
                    onChange={(value) => {
                      setDeliveryRunPurchaseType(value);
                      setDeliveryRunScheduleId("");
                    }}
                    options={[
                      { value: "ALL", label: "All purchases" },
                  { value: "POS", label: "POS only" },
                      { value: "RETAIL", label: "Retail only" },
                      { value: "WHOLESALE", label: "Wholesale only" },
                    ]}
                  />

	                  <Select
	                    allowClear
	                    placeholder="Filter by location"
                    style={{ width: 210 }}
                    value={deliveryRunLocationId || undefined}
                    disabled={selectedRowKeys.length > 0}
                    onChange={(v) => {
                      setDeliveryRunLocationId(v || "");
                      setDeliveryRunScheduleId("");
                    }}
                    options={locationOptions}
                  />

                  <Select
                    allowClear
                    placeholder="Filter by delivery slot"
                    style={{ flex: "1 1 260px", minWidth: 240 }}
                    value={deliveryRunScheduleId || undefined}
                    disabled={selectedRowKeys.length > 0}
                    onChange={(v) => setDeliveryRunScheduleId(v || "")}
                    options={deliveryRunScheduleOptions}
                  />

                  <Button
                    icon={<DownloadOutlined />}
                    onClick={exportDeliveryList}
                    style={{ justifySelf: "start" }}
                  >
                    {selectedRowKeys.length
                      ? `Excel (${selectedRowKeys.length})`
                      : "Delivery list"}
                  </Button>

                  <Button
                    icon={<FilePdfOutlined />}
                    onClick={exportDeliveryRunPdf}
                    style={{ justifySelf: "start" }}
                  >
                    {selectedRowKeys.length
                      ? `Notes (${selectedRowKeys.length})`
                      : "Delivery notes"}
                  </Button>
                </div>
              </Card>
            </div>
          </div>
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gap: 10,
            marginBottom: 16,
          }}
        >
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <Title level={4} style={{ margin: 0, flex: 1 }}>
              {orderView === "archive" ? "Archive" : "Orders"}
            </Title>

            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => openOrderEditor(null)}
            />

            <Dropdown menu={{ items: moreMenuItems }} trigger={["click"]}>
              <Button icon={<FilterOutlined />}>Actions</Button>
            </Dropdown>
          </div>

          <Segmented
            block
            value={orderView}
            onChange={(v) => {
              setOrderView(v as "active" | "archive");
              setSelectedRowKeys([]);
              setExpandedRowKeys([]);
            }}
            options={[
              { label: "Active", value: "active" },
              { label: "Archive", value: "archive" },
            ]}
          />

          <Select
            aria-label="Filter orders by purchase type"
            size="large"
            value={purchaseTypeFilter}
            onChange={(value) => {
              setPurchaseTypeFilter(value);
              setSelectedRowKeys([]);
              setExpandedRowKeys([]);
            }}
            options={[
              { value: "ALL", label: "All purchases" },
                  { value: "POS", label: "POS only" },
              { value: "RETAIL", label: "Retail only" },
              { value: "WHOLESALE", label: "Wholesale only" },
            ]}
          />
        </div>
      )}

      <div style={{ marginBottom: 16 }}>
        <Input
          aria-label="Search orders by customer or order number"
          placeholder="Search customer, business or order number"
          prefix={<SearchOutlined />}
          allowClear
          size="large"
          value={orderSearch}
          onChange={event => {
            setOrderSearch(event.target.value);
            setSelectedRowKeys([]);
            setExpandedRowKeys([]);
          }}
        />
        <Text type="secondary">
          Matches partial names and numbers, including small typos. Searches within the current filters.
          {orderSearch.trim() ? ` ${visibleOrderSummary.count} matching order${visibleOrderSummary.count === 1 ? "" : "s"}.` : ""}
        </Text>
      </div>

      {!isMobile && (
        <>
          <Card size="small" style={{ marginBottom: 12 }}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                gap: 12,
              }}
            >
              <div>
                <Text type="secondary">All orders total</Text>
                <div
                  style={{
                    color: "var(--aca-forest)",
                    fontSize: 28,
                    fontWeight: 900,
                    lineHeight: 1.1,
                  }}
                >
                  {money(allOrderSummary.total)}
                </div>
                <Text type="secondary">{allOrderSummary.count} orders</Text>
              </div>

              <div>
                <Text type="secondary">Visible order total</Text>
                <div
                  style={{
                    color: "var(--aca-forest)",
                    fontSize: 28,
                    fontWeight: 900,
                    lineHeight: 1.1,
                  }}
                >
                  {money(visibleOrderSummary.total)}
                </div>
              </div>

              <div>
                <Text type="secondary">Visible orders</Text>
                <div style={{ fontSize: 24, fontWeight: 900, lineHeight: 1.2 }}>
                  {visibleOrderSummary.count}
                </div>
              </div>

              <div>
                <Text type="secondary">Average order</Text>
                <div style={{ fontSize: 24, fontWeight: 900, lineHeight: 1.2 }}>
                  {money(visibleOrderSummary.average)}
                </div>
              </div>
            </div>
          </Card>

          <div
            style={{
              marginBottom: 12,
              display: "flex",
              gap: 10,
              alignItems: "center",
            }}
          >
            <Text type="secondary">
              {selectedRowKeys.length
                ? `${selectedRowKeys.length} selected — exports below will use only these orders.`
                : "Select orders in the table to export only those orders."}
            </Text>
          </div>
        </>
      )}

      {isMobile ? (
        <Card size="small" style={{ marginBottom: 12 }}>
          <Space direction="vertical" size={2}>
            <Text type="secondary">All orders total</Text>
            <Text strong style={{ color: "var(--aca-forest)", fontSize: 22 }}>
              {money(allOrderSummary.total)}
            </Text>
            <Text type="secondary">{allOrderSummary.count} orders overall</Text>
            <Divider style={{ margin: "8px 0" }} />
            <Text type="secondary">Visible order total</Text>
            <Text strong style={{ color: "var(--aca-forest)", fontSize: 22 }}>
              {money(visibleOrderSummary.total)}
            </Text>
            <Text type="secondary">
              {visibleOrderSummary.count} orders • Avg{" "}
              {money(visibleOrderSummary.average)}
            </Text>
          </Space>
        </Card>
      ) : null}

      {orderView === "archive" ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="Delivered orders remain available here"
          description="Expand a group to view orders, including POS sales. Use Reverse POS sale on a POS order to restore stock and record a reversal reason."
        />
      ) : null}

      {grouped.length === 0 ? (
        <Empty
          description={orderSearch.trim() ? "No matching orders. Try another name or order number, or adjust your filters." : "No orders found"}
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ) : (
        <Collapse
          key={`${orderView}:${orderSearch}`}
          items={collapseItems}
          defaultActiveKey={grouped.map((g) => g.locationId)}
        />
      )}

      <Drawer
        title="Order status"
        placement="bottom"
        height="50vh"
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
      >
        <div style={{ display: "grid", gap: 12 }}>
          <Select
            value={bulkStatus}
            onChange={setBulkStatus}
            style={{ width: "100%" }}
            size="large"
            options={STATUS_OPTIONS}
          />

          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Text>Send WhatsApp</Text>
            <Switch checked={sendWhatsApp} onChange={setSendWhatsApp} />
          </div>

          <Button
            type="primary"
            size="large"
            onClick={applyBulkStatus}
            loading={bulkLoading}
            block
          >
            Apply to selected ({selectedRowKeys.length})
          </Button>

          <Button
            size="large"
            onClick={markSelectedDelivered}
            loading={bulkLoading}
            disabled={selectedRowKeys.length === 0}
            block
          >
            Mark selected delivered
          </Button>
        </div>
      </Drawer>

      <Drawer
        title="Export packing list"
        placement="bottom"
        height="60vh"
        open={packingOpen}
        onClose={() => setPackingOpen(false)}
      >
        <div style={{ display: "grid", gap: 12 }}>
          {selectedRowKeys.length ? (
            <Alert
              type="info"
              showIcon
              message={`${selectedRowKeys.length} selected order${selectedRowKeys.length === 1 ? "" : "s"}`}
              description="The Excel file will contain only the selected orders."
            />
          ) : null}
          <Select
            allowClear
            placeholder="All schedules"
            style={{ width: "100%" }}
            value={packingScheduleId || undefined}
            onChange={(v) => setPackingScheduleId(v || "")}
            options={packingScheduleOptions}
            size="large"
            disabled={selectedRowKeys.length > 0}
          />

          <Button
            type="primary"
            size="large"
            onClick={exportPackingList}
            icon={<DownloadOutlined />}
            block
          >
            {selectedRowKeys.length
              ? `Export ${selectedRowKeys.length} selected`
              : "Export Excel"}
          </Button>
        </div>
      </Drawer>

      <Drawer
        title="Export delivery notes"
        placement="bottom"
        height="60vh"
        open={deliveryRunOpen}
        onClose={() => setDeliveryRunOpen(false)}
	      >
	        <div style={{ display: "grid", gap: 12 }}>
	          {selectedRowKeys.length ? (
	            <Alert
	              type="info"
	              showIcon
	              message={`${selectedRowKeys.length} selected order${selectedRowKeys.length === 1 ? "" : "s"}`}
	              description="Both exports will contain only the selected orders."
	            />
	          ) : null}

	          <Select
	            aria-label="Filter delivery exports by purchase type"
	            size="large"
	            value={deliveryRunPurchaseType}
	            disabled={selectedRowKeys.length > 0}
	            onChange={(value) => {
	              setDeliveryRunPurchaseType(value);
	              setDeliveryRunScheduleId("");
	            }}
	            options={[
	              { value: "ALL", label: "All purchases" },
                  { value: "POS", label: "POS only" },
	              { value: "RETAIL", label: "Retail only" },
	              { value: "WHOLESALE", label: "Wholesale only" },
	            ]}
	          />

	          <Select
	            allowClear
	            placeholder="Filter by location"
            style={{ width: "100%" }}
            value={deliveryRunLocationId || undefined}
            disabled={selectedRowKeys.length > 0}
            onChange={(v) => {
              setDeliveryRunLocationId(v || "");
              setDeliveryRunScheduleId("");
            }}
            options={locationOptions}
            size="large"
          />

          <Select
            allowClear
            placeholder="Filter by delivery slot"
            style={{ width: "100%" }}
            value={deliveryRunScheduleId || undefined}
            disabled={selectedRowKeys.length > 0}
            onChange={(v) => setDeliveryRunScheduleId(v || "")}
            options={deliveryRunScheduleOptions}
            size="large"
          />

          <Button
            type="primary"
            size="large"
            icon={<DownloadOutlined />}
            onClick={exportDeliveryList}
            block
          >
            {selectedRowKeys.length
              ? `Export ${selectedRowKeys.length} selected to Excel`
              : "Export delivery list"}
          </Button>

          <Button
            size="large"
            icon={<FilePdfOutlined />}
            onClick={exportDeliveryRunPdf}
            block
          >
            {selectedRowKeys.length
              ? `Export ${selectedRowKeys.length} selected notes`
              : "Export delivery notes"}
          </Button>
        </div>
      </Drawer>

      <Modal title={`Delete order ${deletingOrder?.orderNo || ""}?`} open={!!deletingOrder}
        onCancel={() => { if (!deleting) setDeletingOrder(null); }} onOk={confirmDelete}
        okText="Delete order" okButtonProps={{ danger: true }} confirmLoading={deleting} width={720}>
        <p>This permanently deletes the order. {deletingOrder?.noStockReturnReason || "Return these items to stock? Uncheck any items you do not want returned."}</p>
        <Table rowKey="id" size="small" pagination={false} dataSource={deletingOrder?.items || []}
          scroll={{ x: 540 }} columns={[
            { title: "Return", render: (_: unknown, item: NonNullable<typeof deletingOrder>["items"][number]) =>
              <Checkbox disabled={!item.canReturn || deleting} checked={returnItemIds.includes(item.id)}
                onChange={event => setReturnItemIds(ids => event.target.checked ? [...ids, item.id] : ids.filter(id => id !== item.id))} /> },
            { title: "Item", dataIndex: "name" },
            { title: "Packs", dataIndex: "qty" },
            { title: "Current stock", dataIndex: "stockQty" },
            { title: "New stock", render: (_: unknown, item: NonNullable<typeof deletingOrder>["items"][number]) => item.stockQty +
              (deletingOrder?.items || []).filter(row => row.productId === item.productId && returnItemIds.includes(row.id)).reduce((sum, row) => sum + row.qty, 0) },
          ]} />
        {!deletingOrder?.noStockReturnReason && deletingOrder?.items.some(item => !item.canReturn) && <p>Delivered items and items without reserved stock cannot be returned through order deletion.</p>}
      </Modal>
      <Modal
        title={
          packingOrder ? `Pack Order — ${packingOrder.orderNo}` : "Pack Order"
        }
        open={!!packingOrder && !createOrderOpen}
        onCancel={() => {
          setPackingOrder(null);
          setPackingItems({});
          setPackingBagCount(null);
        }}
        onOk={savePacking}
        okText="Save Packing"
        width={950}
      >
        {packingOrder ? (
          <div style={{ display: "grid", gap: 14 }}>
            {packingShortages.length > 0 && <Alert type="error" showIcon message="Stock shortages at last packing attempt" description={<>
              <ul style={{ margin: "8px 0", paddingLeft: 20 }}>{packingShortages.map(item => <li key={item.productId}>
                <strong>{item.productName}</strong>: {item.requested} packet(s) required, {item.available} available ({Math.max(0, item.requested - item.available)} short).
              </li>)}</ul>
              Adjust quantities or add stock, then save packing to check again.
            </>} />}
            <Button icon={<EditOutlined />} onClick={() => openOrderEditor(packingOrder)}>
              Edit order (keep entered weights)
            </Button>
            <Alert
              type={packingValidation.ok ? "success" : "warning"}
              showIcon
              message={
                packingValidation.ok
                  ? "All items are ready to save."
                  : "All items must be packed. Kg items need one weight per pack ordered."
              }
              description={
                !packingValidation.ok
                  ? packingValidation.missing.join(" | ")
                  : undefined
              }
            />

            <div
              style={{
                display: "grid",
                gridTemplateColumns: isMobile
                  ? "1fr"
                  : "repeat(4, minmax(0, 1fr))",
                gap: 12,
              }}
            >
              <Card size="small">
                <Text type="secondary">
                  {isWholesaleOrder(packingOrder) ? "Company" : "Customer"}
                </Text>
                <div style={{ fontWeight: 800, marginTop: 4 }}>
                  {orderDisplayName(packingOrder)}
                </div>
                {isWholesaleOrder(packingOrder) &&
                String(packingOrder.businessName || "").trim() ? (
                  <Text type="secondary">
                    Contact: {packingOrder.customerName}
                  </Text>
                ) : null}
              </Card>

              <Card size="small">
                <Text type="secondary">Status</Text>
                <div style={{ fontWeight: 800, marginTop: 4 }}>
                  {packingOrder.status === "ORDER_PLACED"
                    ? "Ready to Pack"
                    : packingOrder.status.replace(/_/g, " ")}
                </div>
              </Card>

              <Card size="small">
                <Text type="secondary">Order</Text>
                <div style={{ fontWeight: 800, marginTop: 4 }}>
                  {packingOrder.orderNo}
                </div>
              </Card>

              <Card size="small">
                <Text type="secondary">Number of bags for delivery</Text>
                <InputNumber
                  min={1}
                  precision={0}
                  value={packingBagCount}
                  onChange={(value) =>
                    setPackingBagCount(value === null ? null : Number(value))
                  }
                  placeholder="Bags"
                  style={{ width: "100%", marginTop: 4 }}
                />
              </Card>
            </div>

            <div style={{ display: "grid", gap: 10 }}>
              {(packingOrder.items || []).map((item) => {
                const state = packingItems[item.id] || {
                  itemId: item.id,
                  packed: false,
                  weights: isKgItem(item)
                    ? parseExistingWeights(item as any)
                    : [],
                };

                return (
                  <div key={item.id}>
                  <Button size="small" icon={<EditOutlined />} style={{ marginBottom: 6 }} onClick={() => openAmendModal(packingOrder, item)}>
                    Adjust quantity / remove item
                  </Button>
                  <PackingItemRow
                    item={item}
                    state={state}
                    isMobile={isMobile}
                    onChangePacked={(checked) =>
                      setPackingItems((prev) => ({
                        ...prev,
                        [item.id]: {
                          ...state,
                          packed: checked,
                        },
                      }))
                    }
                    onChangeWeightValue={(index, value) =>
                      setPackingItems((prev) => {
                        const nextWeights = [...(state.weights || [])];

                        nextWeights[index] = {
                          ...(nextWeights[index] || { unit: "kg" }),
                          value,
                        };

                        return {
                          ...prev,
                          [item.id]: {
                            ...state,
                            weights: nextWeights,
                          },
                        };
                      })
                    }
                    onChangeWeightUnit={(index, unit) =>
                      setPackingItems((prev) => {
                        const nextWeights = [...(state.weights || [])];

                        nextWeights[index] = {
                          ...(nextWeights[index] || { value: undefined }),
                          unit,
                        };

                        return {
                          ...prev,
                          [item.id]: {
                            ...state,
                            weights: nextWeights,
                          },
                        };
                      })
                    }
                  />
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal title={reversingOrder ? `Reverse POS sale — ${reversingOrder.orderNo}` : "Reverse POS sale"}
        open={Boolean(reversingOrder)} onCancel={() => { if (!savingReversal) setReversingOrder(null); }}
        onOk={reversePosSale} okText="Reverse sale and restore stock" okButtonProps={{ danger: true, disabled: !reversalReason.trim() }}
        confirmLoading={savingReversal} closable={!savingReversal} maskClosable={!savingReversal}>
        <Alert type="warning" showIcon message={`Reverse ${money(reversingOrder?.total || 0)} and restore the sold stock?`}
          description="Only reverse a mistaken sale or goods that have been returned and can be sold again. The original sale stays in Archive, and the reversal is excluded from revenue. Any payment refund must be handled separately." style={{ marginBottom: 16 }} />
        <label><Text strong>Reason for reversal (required)</Text>
          <Input.TextArea aria-label="Reason for POS reversal" value={reversalReason} maxLength={2000} showCount rows={3} disabled={savingReversal}
            onChange={event => setReversalReason(event.target.value)} placeholder="e.g. Sale entered twice; no goods left stock" style={{ marginTop: 8 }} />
        </label>
      </Modal>

      <Modal
        title="Adjust order item"
        open={Boolean(amendOrder && amendItem)}
        onCancel={() => {
          setAmendOrder(null);
          setAmendItem(null);
          setAmendReason("");
        }}
        onOk={confirmAmendOrderItem}
        okText={amendQty === 0 ? amendStockAction === "UNAVAILABLE" ? "Mark Unavailable" : "Remove Item" : "Save Quantity"}
        confirmLoading={savingAmend}
      >
        {amendItem ? (
          <div style={{ display: "grid", gap: 12 }}>
            <Alert
              type="info"
              showIcon
              message="Reduce the order quantity"
              description={needsStockChoice(amendOrder) ? "Choose unavailable for missing packs, or return to stock for packs that are physically available. Only previously reserved packs can be returned to stock." : "This order has not reserved stock. Reducing its quantity will not add packs to stock."}
            />

            <div>
              <Text type="secondary">Product</Text>
              <div style={{ fontWeight: 800 }}>
                {itemProductLabel(amendItem)}
              </div>
            </div>

            <div>
              <Text type="secondary">New quantity</Text>
              <InputNumber
                min={0}
                max={Math.max(0, Number((amendItem as any).qty || 0))}
                precision={0}
                value={amendQty}
                onChange={(value) => setAmendQty(Number(value ?? 0))}
                style={{ width: "100%", marginTop: 6 }}
              />
              <Text type="secondary" style={{ fontSize: 12 }}>
                Set to 0 to mark this item out of stock. Current quantity:{" "}
                {Number((amendItem as any).qty || 0)}
              </Text>
            </div>

            {needsStockChoice(amendOrder) && <div>
              <Text type="secondary">What happened to the removed packs?</Text>
              <Select<RemovedStockAction>
                aria-label="Stock handling for reduced order quantity"
                value={amendStockAction}
                onChange={setAmendStockAction}
                options={REMOVED_STOCK_OPTIONS}
                style={{ width: "100%", marginTop: 6 }}
              />
            </div>}

            <div>
              <Text type="secondary">Reason (optional)</Text>
              <Input.TextArea
                rows={2}
                value={amendReason}
                onChange={(event) => setAmendReason(event.target.value)}
                placeholder="e.g. physical stock correction"
              />
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        title="Waste product"
        open={wasteModalOpen}
        onCancel={() => {
          setWasteModalOpen(false);
          setWasteOrder(null);
          setWasteItem(null);
          setWasteQty(1);
        }}
        onOk={confirmWasteOrderItem}
        okText="Waste"
        okButtonProps={{ danger: true }}
        confirmLoading={savingWaste}
      >
        {wasteItem ? (
          <div style={{ display: "grid", gap: 12 }}>
            <Alert
              type="warning"
              showIcon
              message="Record product waste"
              description="This will reduce the quantity on the order. If you waste the full quantity, the item will be removed from the order."
            />

            <div>
              <Text type="secondary">Product</Text>
              <div style={{ fontWeight: 800 }}>
                {itemProductLabel(wasteItem)}
              </div>
            </div>

            <div>
              <Text type="secondary">Quantity to waste</Text>
              <InputNumber
                min={1}
                max={Math.max(1, Number((wasteItem as any).qty || 1))}
                value={wasteQty}
                onChange={(v) => setWasteQty(Number(v || 1))}
                style={{ width: "100%", marginTop: 6 }}
              />
              <Text type="secondary" style={{ fontSize: 12 }}>
                Current order quantity: {Number((wasteItem as any).qty || 0)}
              </Text>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        title={editingOrder ? `Edit Order — ${editingOrder.orderNo}` : "Create Order"}
        open={createOrderOpen}
        onCancel={closeOrderEditor}
        onOk={createAdminOrder}
        okText={editingOrder ? "Save Changes" : "Create Order"}
        confirmLoading={savingCreateOrder}
        width={900}
      >
        <div style={{ display: "grid", gap: 14 }}>
          <Alert
            type="info"
            showIcon
            message={
              editingOrder
                ? "Edit customer, delivery, or product details"
                : "Create an order for a customer"
            }
            description={
              editingOrder
                ? "Changes may require packing again. Existing weights are retained where possible. When reducing or removing packs, choose whether they are unavailable or can be returned to stock."
                : "Use this for phone, WhatsApp, or in-person orders that were not placed through the online shop. The order enters the same packing and delivery workflow."
            }
          />

          <div
            style={{
              display: "grid",
              gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
              gap: 12,
            }}
          >
            <div>
              <Text type="secondary">Customer name</Text>
              <Input
                value={createCustomerName}
                onChange={(e) => setCreateCustomerName(e.target.value)}
                placeholder="Customer name"
              />
            </div>

            <div>
              <Text type="secondary">Customer phone</Text>
              <Input
                value={createCustomerPhone}
                onChange={(e) => setCreateCustomerPhone(e.target.value)}
                placeholder="Customer phone"
              />
            </div>

            <div>
              <Text type="secondary">Customer email</Text>
              <Input
                value={createCustomerEmail}
                onChange={(e) => setCreateCustomerEmail(e.target.value)}
                placeholder="Optional"
              />
            </div>

            <div>
              <Text type="secondary">Business name</Text>
              <Input
                value={createBusinessName}
                onChange={(e) => setCreateBusinessName(e.target.value)}
                placeholder="Optional"
              />
            </div>

            <div>
              <Text type="secondary">Requested delivery date</Text>
              <Input
                type="date"
                value={createRequestedDeliveryDate}
                onChange={(e) => setCreateRequestedDeliveryDate(e.target.value)}
              />
            </div>

            <div>
              <Text type="secondary">Delivery address</Text>
              <Input
                value={createPersonalAddress}
                onChange={(e) => setCreatePersonalAddress(e.target.value)}
                placeholder="Enter the delivery address"
              />
            </div>

            <div>
              <Text type="secondary">Pricing tier</Text>
              <Select
                value={createPricingTier}
                onChange={setCreatePricingTier}
                style={{ width: "100%" }}
                options={[
                  { value: "RETAIL", label: "Retail" },
                  { value: "WHOLESALE", label: "Wholesale" },
                ]}
              />
            </div>

            <div>
              <Text type="secondary">Delivery location</Text>
              <Select
                allowClear
                value={createDropoffLocationId || undefined}
                onChange={(v) => {
                  setCreateDropoffLocationId(v || "");
                  setCreateDeliveryScheduleId("");
                }}
                placeholder="Select location"
                style={{ width: "100%" }}
                options={locationOptions}
              />
            </div>

            <div>
              <Text type="secondary">Delivery schedule</Text>
              <Select
                allowClear
                value={createDeliveryScheduleId || undefined}
                onChange={(v) => setCreateDeliveryScheduleId(v || "")}
                placeholder="Select schedule"
                style={{ width: "100%" }}
                options={createScheduleOptions}
              />
            </div>
          </div>

          <div>
            <Text type="secondary">Notes</Text>
            <Input.TextArea
              value={createNotes}
              onChange={(e) => setCreateNotes(e.target.value)}
              rows={2}
              placeholder="Optional"
            />
          </div>

          <Checkbox
            checked={createWhatsAppConsent}
            onChange={(e) => setCreateWhatsAppConsent(e.target.checked)}
          >
            The customer explicitly agreed to receive optional order-status
            messages by WhatsApp and was told they may withdraw consent.
          </Checkbox>

          <Divider style={{ margin: "4px 0" }} />

          <div style={{ display: "grid", gap: 10 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 12,
                alignItems: "center",
              }}
            >
              <Text strong>Products</Text>
              <Button
                size="small"
                icon={<PlusOutlined />}
                onClick={() =>
                  setCreateItems((prev) => [...prev, { productId: "", qty: 1 }])
                }
              >
                Add product
              </Button>
            </div>

            {createItems.map((row, index) => (
              <Card size="small" key={index}>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: isMobile ? "1fr" : "1fr 100px 150px 90px",
                    gap: 10,
                    alignItems: "center",
                  }}
                >
                  <Select
                    showSearch
                    value={row.productId || undefined}
                    onChange={(v) =>
                      setCreateItems((prev) =>
                        prev.map((x, i) =>
                          i === index ? { ...x, productId: v, productDiscountPercent: undefined } : x,
                        ),
                      )
                    }
                    placeholder="Select product"
                    options={productOptions}
                    optionFilterProp="label"
                  />

                  <InputNumber
                    min={1}
                    value={row.qty}
                    onChange={(v) =>
                      setCreateItems((prev) =>
                        prev.map((x, i) =>
                          i === index ? { ...x, qty: Number(v || 1) } : x,
                        ),
                      )
                    }
                    style={{ width: "100%" }}
                  />

                  <label>
                    <Text type="secondary">Product discount (%)</Text>
                    <InputNumber
                      aria-label={`Product ${index + 1} discount percent`}
                      min={0}
                      max={100}
                      precision={2}
                      value={row.productDiscountPercent ?? activeProductDiscount(adminProducts.find(product => product.id === row.productId))}
                      onChange={(value) => setCreateItems(prev => prev.map((item, i) =>
                        i === index ? { ...item, productDiscountPercent: Number(value || 0) } : item,
                      ))}
                      style={{ width: "100%" }}
                    />
                  </label>

                  <Button
                    danger
                    disabled={createItems.length <= 1}
                    onClick={() =>
                      setCreateItems((prev) =>
                        prev.filter((_, i) => i !== index),
                      )
                    }
                  >
                    Remove
                  </Button>
                </div>
              </Card>
            ))}
            {reducedOrderItems.length > 0 && needsStockChoice(editingOrder) && (
              <Alert
                type="warning"
                showIcon
                message="Choose what happens to the removed packs"
                description={<div style={{ display: "grid", gap: 8 }}>
                  <Text>{reducedOrderItems.map(item => `${item.productName}: ${item.removed} pack(s)`).join(", ")}</Text>
                  <Select<RemovedStockAction>
                    aria-label="Stock handling for removed order packs"
                    placeholder="Select unavailable or return to stock"
                    value={removedStockAction}
                    onChange={setRemovedStockAction}
                    options={REMOVED_STOCK_OPTIONS}
                    style={{ width: "100%" }}
                  />
                  <Text>Unavailable packs will not be added to stock. Return packs only if they are physically available and were reserved for this order. This choice applies to all reductions in this save.</Text>
                </div>}
              />
            )}
            <label>
              <Text strong>Whole-order discount (%)</Text>
              <InputNumber
                aria-label="Whole-order discount percent"
                min={0}
                max={100}
                precision={2}
                value={createOrderDiscountPercent}
                onChange={value => setCreateOrderDiscountPercent(Number(value || 0))}
                style={{ width: "100%", marginTop: 6 }}
              />
            </label>
            <Text type="secondary">
              Active product discounts apply automatically; you can override them above.
              No code needed. The whole-order discount applies after product discounts
              and any existing code discount. Enter 0 for no discount. Weight-based
              prices are finalized when the order is packed.
            </Text>
          </div>
        </div>
      </Modal>

      <Modal
        title="Packer Initials"
        open={packingInitialsOpen}
        onCancel={() => setPackingInitialsOpen(false)}
        onOk={confirmSavePacking}
        okText="Confirm Save"
        confirmLoading={savingPacking}
      >
        <div style={{ display: "grid", gap: 12 }}>
          <Text>Enter the initials of the person packing this order.</Text>

          <Input
            value={packerInitials}
            onChange={(e) => setPackerInitials(e.target.value.toUpperCase())}
            placeholder="e.g. BB"
            maxLength={8}
          />
        </div>
      </Modal>
    </Card>
  );
}
