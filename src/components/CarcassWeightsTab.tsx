import React, { useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Divider,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Tabs,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import dayjs from "dayjs";
import { SearchOutlined } from "@ant-design/icons";
import { isAxiosError } from "axios";
import { api } from "../api/client";
import type { AdminPermission } from "../pages/admin/AdminDashboardPage";

const { Text } = Typography;

type AnimalKind = "beef" | "pig" | "lamb" | "chicken" | "carcass";
type BeefConfiguration =
  | "FULL_CARCASS"
  | "SIDE"
  | "TWO_HINDQUARTERS"
  | "TWO_FOREQUARTERS";
type SourcePart =
  | "HINDQUARTER_1"
  | "HINDQUARTER_2"
  | "FOREQUARTER_1"
  | "FOREQUARTER_2"
  | "WHOLE_CARCASS"
  | "WHOLE_BATCH";

const partLabels: Record<SourcePart, string> = {
  HINDQUARTER_1: "Hindquarter 1",
  HINDQUARTER_2: "Hindquarter 2",
  FOREQUARTER_1: "Forequarter 1",
  FOREQUARTER_2: "Forequarter 2",
  WHOLE_CARCASS: "Whole carcass",
  WHOLE_BATCH: "Whole chicken batch",
};

const beefQuarterFields = [
  ["hindquarterWeight1Kg", "Hindquarter 1", "HINDQUARTER_1"],
  ["hindquarterWeight2Kg", "Hindquarter 2", "HINDQUARTER_2"],
  ["forequarterWeight1Kg", "Forequarter 1", "FOREQUARTER_1"],
  ["forequarterWeight2Kg", "Forequarter 2", "FOREQUARTER_2"],
] as const;

const beefDryQuarterFields = [
  ["hindquarterDryWeight1Kg", "Hindquarter 1", "HINDQUARTER_1", "hindquarterWeight1Kg"],
  ["hindquarterDryWeight2Kg", "Hindquarter 2", "HINDQUARTER_2", "hindquarterWeight2Kg"],
  ["forequarterDryWeight1Kg", "Forequarter 1", "FOREQUARTER_1", "forequarterWeight1Kg"],
  ["forequarterDryWeight2Kg", "Forequarter 2", "FOREQUARTER_2", "forequarterWeight2Kg"],
] as const;

const beefConfigurationParts: Record<BeefConfiguration, SourcePart[]> = {
  FULL_CARCASS: ["HINDQUARTER_1", "HINDQUARTER_2", "FOREQUARTER_1", "FOREQUARTER_2"],
  SIDE: ["HINDQUARTER_1", "FOREQUARTER_1"],
  TWO_HINDQUARTERS: ["HINDQUARTER_1", "HINDQUARTER_2"],
  TWO_FOREQUARTERS: ["FOREQUARTER_1", "FOREQUARTER_2"],
};

const beefConfigurationLabels: Record<BeefConfiguration, string> = {
  FULL_CARCASS: "Full carcass (2 hindquarters + 2 forequarters)",
  SIDE: "One side (1 hindquarter + 1 forequarter)",
  TWO_HINDQUARTERS: "Two hindquarters",
  TWO_FOREQUARTERS: "Two forequarters",
};

type ProductOption = {
  id: string;
  name: string;
  unit: string;
  avgWeightG?: number | null;
  stockQty?: number;
  categoryId?: string | null;
  isFifthQuarter?: boolean;
  isForProcessing?: boolean;
};

type CategoryOption = { id: string; name: string; key: string };

type Output = {
  stockTracked?: boolean;
  id: string;
  productId: string;
  totalWeightKg: number | string;
  packetCount: number;
  product?: ProductOption;
  wholeSale?: {
    id: string;
    weightKg: number | string;
    soldAt: string;
    buyer?: string | null;
    salePrice?: number | string | null;
    notes?: string | null;
  } | null;
  downstreamBatches?: Array<{
    id: string;
    inputWeightKg: number | string;
    outputs?: Array<{ totalWeightKg: number | string }>;
  }>;
};

type SourceAllocation = { sourcePart: SourcePart; weightKg: number };

type ProcessingBatch = {
  sourceAllocations?: SourceAllocation[] | null;
  id: string;
  carcassBatchId?: string | null;
  sourcePart?: SourcePart | null;
  sourceOutputId?: string | null;
  sourceOutput?: Output | null;
  processedAt: string;
  inputWeightKg: number | string;
  notes?: string | null;
  outputs?: Output[];
};

type FifthQuarterRow = {
  id: string;
  productId: string;
  totalWeightKg: number | string;
  packetCount: number;
  notes?: string | null;
  product?: ProductOption;
  processingBatches?: ProcessingBatch[];
};

type QuarterSale = {
  id: string;
  sourcePart: SourcePart;
  weightKg: number | string;
  soldAt: string;
  buyer?: string | null;
  salePrice?: number | string | null;
  notes?: string | null;
};

export type CarcassBatchRecord = {
  completedAt?: string | null;
  id: string;
  animalId: string;
  meatCategoryId?: string | null;
  slaughterSheetNumber?: number | null;
  slaughterSheetYear?: number | null;
  liveWeightDate?: string | null;
  liveWeightKg?: number | string | null;
  noHq?: number | null;
  batchQuantity?: number | null;
  weighedAt: string;
  hindquarterDryDate?: string | null;
  forequarterDryDate?: string | null;
  notes?: string | null;
  meatCategory?: CategoryOption | null;
  hindquarterWeight1Kg: number | string;
  hindquarterWeight2Kg: number | string;
  forequarterWeight1Kg: number | string;
  forequarterWeight2Kg: number | string;
  hindquarterDryWeight1Kg?: number | string | null;
  hindquarterDryWeight2Kg?: number | string | null;
  forequarterDryWeight1Kg?: number | string | null;
  forequarterDryWeight2Kg?: number | string | null;
  fifthQuarterWeightKg?: number | string | null;
  totalCarcassWeightKg: number | string;
  totalWetWeightKg: number | string;
  totalDryWeightKg?: number | string | null;
  dryWeights?: FifthQuarterRow[];
  processingBatches?: ProcessingBatch[];
  quarterSales?: QuarterSale[];
};

type FifthQuarterItem = {
  productId: string;
  totalWeightKg: number;
  packetCount: number;
  notes?: string;
};

type WetForm = {
  meatCategoryId: string;
  animalId: string;
  liveWeightDate: dayjs.Dayjs;
  liveWeightKg: number;
  beefConfiguration: BeefConfiguration;
  noHq: number;
  batchQuantity?: number | null;
  totalCarcassWeightKg: number;
  hindquarterWeight1Kg: number;
  hindquarterWeight2Kg: number;
  forequarterWeight1Kg: number;
  forequarterWeight2Kg: number;
  fifthQuarterItems: FifthQuarterItem[];
  notes?: string;
};

type DryForm = {
  weighedAt: dayjs.Dayjs;
  hindquarterDryDate?: dayjs.Dayjs | null;
  forequarterDryDate?: dayjs.Dayjs | null;
  hindquarterDryWeight1Kg?: number | null;
  hindquarterDryWeight2Kg?: number | null;
  forequarterDryWeight1Kg?: number | null;
  forequarterDryWeight2Kg?: number | null;
  totalDryWeightKg?: number | null;
};

type ProcessingForm = {
  sourceParts?: SourcePart[];
  sourceAllocations?: SourceAllocation[];
  sourcePart?: SourcePart;
  processedAt: dayjs.Dayjs;
  inputWeightKg: number;
  notes?: string;
  outputs: Array<{ productId: string; totalWeightKg: number; packetCount: number }>;
};

type ProcessingErrorBody = {
  error?: string;
  issues?: Array<{ path: Array<string | number>; message: string }>;
  details?: { formErrors?: string[]; fieldErrors?: Record<string, string[]> };
};

function processingFieldLabel([field, row, key]: Array<string | number>) {
  if (field === "outputs" && typeof row === "number") {
    const label = key === "totalWeightKg" ? "Processed weight" : key === "packetCount" ? "Packets" : "Product";
    return `Product row ${row + 1} · ${label}`;
  }
  if (field === "sourceAllocations" && typeof row === "number") {
    return `Quarter contribution ${row + 1}`;
  }
  switch (field) {
    case "outputs": return "Finished products";
    case "sourceAllocations": return "Quarter contributions";
    case "inputWeightKg": return "Source weight";
    case "sourceParts":
    case "sourcePart":
    case "sourceOutputId":
    case "carcassBatchId": return "Cut from";
    case "processedAt": return "Processing date";
    case "notes": return "Notes";
    default: return "";
  }
}

function formatProcessingIssue(path: Array<string | number>, message: string) {
  const label = processingFieldLabel(path);
  return label ? `${label}: ${message}` : message;
}

function processingErrorMessages(error: unknown): string[] {
  if (!isAxiosError<ProcessingErrorBody>(error)) return ["Processing failed. Try again."];
  if (!error.response) return ["Could not reach the server. Check your connection and try again."];
  if (error.response.status >= 500) return ["The server could not save the processing batch. Try again."];

  const data = error.response.data;
  if (data?.issues?.length) {
    return data.issues.map(({ path, message }) => formatProcessingIssue(path, message));
  }
  const details = [
    ...(data?.details?.formErrors ?? []),
    ...Object.entries(data?.details?.fieldErrors ?? {}).flatMap(([field, errors]) =>
      errors.map(message => `${processingFieldLabel([field]) || field}: ${message}`),
    ),
  ];
  return details.length ? details : [data?.error || "Processing failed. Try again."];
}

type SaleForm = {
  sourcePart: SourcePart;
  soldAt: dayjs.Dayjs;
  buyer?: string;
  salePrice?: number | null;
  notes?: string;
};

type ProcessingOutputSaleForm = Omit<SaleForm, "sourcePart">;

function n(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function kg(value: unknown) {
  return `${n(value).toFixed(2)} kg`;
}

function productOptionLabel(product: ProductOption) {
  const averageGrams = n(product.avgWeightG);
  const average =
    averageGrams <= 0
      ? ""
      : averageGrams >= 1000
        ? ` — avg ${Number((averageGrams / 1000).toFixed(3))} kg`
        : ` — avg ${Math.round(averageGrams)} g`;
  return `${product.name} (${product.unit})${average}`;
}

function pct(source: unknown, result: unknown): number | null {
  const original = n(source);
  if (original <= 0) return null;
  return ((original - n(result)) / original) * 100;
}

function pctText(value: number | null) {
  return value === null ? "—" : `${Math.max(0, value).toFixed(1)}%`;
}

function processingOutputWeight(batch: ProcessingBatch) {
  return (batch.outputs || []).reduce(
    (total, output) => total + n(output.totalWeightKg),
    0,
  );
}

function kindOf(category?: { key?: string | null; name?: string | null } | null): AnimalKind {
  const value = `${category?.key || ""} ${category?.name || ""}`.toLowerCase();
  if (/beef|cattle|cow/.test(value)) return "beef";
  if (/pig|pork|swine/.test(value)) return "pig";
  if (/lamb|sheep|mutton/.test(value)) return "lamb";
  if (/chicken|poultry|broiler/.test(value)) return "chicken";
  return "carcass";
}

function hasPermission(permissions: AdminPermission[], needed: AdminPermission) {
  return permissions.includes("admin.full") || permissions.includes(needed);
}

function dryTotal(record: CarcassBatchRecord) {
  if (kindOf(record.meatCategory) === "beef") {
    return n(record.hindquarterDryWeight1Kg) + n(record.hindquarterDryWeight2Kg) + n(record.forequarterDryWeight1Kg) + n(record.forequarterDryWeight2Kg);
  }
  return n(record.totalDryWeightKg);
}

function processingHistory(record: CarcassBatchRecord) {
  return [
    ...(record.processingBatches || []),
    ...(record.dryWeights || []).flatMap((row) => row.processingBatches || []),
  ];
}

function sourceWeight(record: CarcassBatchRecord, part: SourcePart) {
  const kind = kindOf(record.meatCategory);
  const weights: Record<SourcePart, number> = {
    HINDQUARTER_1: n(record.hindquarterDryWeight1Kg),
    HINDQUARTER_2: n(record.hindquarterDryWeight2Kg),
    FOREQUARTER_1: n(record.forequarterDryWeight1Kg),
    FOREQUARTER_2: n(record.forequarterDryWeight2Kg),
    WHOLE_CARCASS: kind === "lamb" || kind === "carcass" ? dryTotal(record) || n(record.totalCarcassWeightKg) : n(record.totalCarcassWeightKg),
    WHOLE_BATCH: n(record.totalCarcassWeightKg),
  };
  return weights[part];
}

function wetQuarterWeight(record: CarcassBatchRecord, part: SourcePart) {
  const weights: Partial<Record<SourcePart, number>> = {
    HINDQUARTER_1: n(record.hindquarterWeight1Kg),
    HINDQUARTER_2: n(record.hindquarterWeight2Kg),
    FOREQUARTER_1: n(record.forequarterWeight1Kg),
    FOREQUARTER_2: n(record.forequarterWeight2Kg),
  };
  return weights[part] || 0;
}

function beefParts(record: CarcassBatchRecord) {
  return (beefConfigurationParts.FULL_CARCASS as SourcePart[]).filter(
    (part) => wetQuarterWeight(record, part) > 0,
  );
}

function inferBeefConfiguration(record: CarcassBatchRecord): BeefConfiguration {
  const present = new Set(beefParts(record));
  for (const configuration of Object.keys(beefConfigurationParts) as BeefConfiguration[]) {
    const parts = beefConfigurationParts[configuration];
    if (parts.length === present.size && parts.every((part) => present.has(part))) return configuration;
  }
  return "FULL_CARCASS";
}

export default function CarcassWeightsTab({
  loading,
  records,
  permissions,
  onReload,
}: {
  loading: boolean;
  records: CarcassBatchRecord[];
  permissions: AdminPermission[];
  onReload: () => void;
}) {
  const canEdit = hasPermission(permissions, "carcassweights.manage");
  const canManage = canEdit || hasPermission(permissions, "carcassweights.operate");
  const [wetForm] = Form.useForm<WetForm>();
  const [dryForm] = Form.useForm<DryForm>();
  const [processingForm] = Form.useForm<ProcessingForm>();
  const [saleForm] = Form.useForm<SaleForm>();
  const [processingOutputSaleForm] = Form.useForm<ProcessingOutputSaleForm>();
  const [wetOpen, setWetOpen] = useState(false);
  const [dryOpen, setDryOpen] = useState(false);
  const [processingOpen, setProcessingOpen] = useState(false);
  const [saleOpen, setSaleOpen] = useState(false);
  const [processingOutputSaleOpen, setProcessingOutputSaleOpen] = useState(false);
  const [editing, setEditing] = useState<CarcassBatchRecord | null>(null);
  const [target, setTarget] = useState<CarcassBatchRecord | null>(null);
  const [processingSourceOutput, setProcessingSourceOutput] = useState<Output | null>(null);
  const [editingProcessingBatch, setEditingProcessingBatch] = useState<ProcessingBatch | null>(null);
  const [processingErrors, setProcessingErrors] = useState<string[]>([]);
  const [processingOutputForSale, setProcessingOutputForSale] = useState<Output | null>(null);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [recordView, setRecordView] = useState("active");
  const [tagSearch, setTagSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [openingNew, setOpeningNew] = useState(false);
  const openingNewRef = useRef(false);

  const selectedCategoryId = Form.useWatch("meatCategoryId", wetForm);
  const selectedCategory = categories.find((category) => category.id === selectedCategoryId);
  const selectedKind = kindOf(selectedCategory);
  const beefConfiguration = Form.useWatch("beefConfiguration", wetForm) || "FULL_CARCASS";
  const wetValues = Form.useWatch([], wetForm);
  const fifthItems = Form.useWatch("fifthQuarterItems", wetForm) || [];
  const dryValues = Form.useWatch([], dryForm);
  const selectedParts: SourcePart[] = Form.useWatch("sourceParts", processingForm) || [];
  const allocations: SourceAllocation[] = Form.useWatch("sourceAllocations", processingForm) || [];
  const mixedSources = selectedParts.length > 1 || Boolean(editingProcessingBatch?.sourceAllocations);
  const processingInput = Form.useWatch("inputWeightKg", processingForm) || 0;
  const processingOutputs = Form.useWatch("outputs", processingForm) || [];

  const fifthProducts = products.filter((product) => product.isFifthQuarter && product.categoryId === selectedCategoryId);
  const outputProducts = products;
  const wetCarcassPreview = selectedKind === "beef"
    ? n(wetValues?.hindquarterWeight1Kg) + n(wetValues?.hindquarterWeight2Kg) + n(wetValues?.forequarterWeight1Kg) + n(wetValues?.forequarterWeight2Kg)
    : n(wetValues?.totalCarcassWeightKg);
  const fifthPreview = fifthItems.reduce((total, item) => total + n(item?.totalWeightKg), 0);
  const dryPreview = selectedKind === "beef"
    ? n(dryValues?.hindquarterDryWeight1Kg) + n(dryValues?.hindquarterDryWeight2Kg) + n(dryValues?.forequarterDryWeight1Kg) + n(dryValues?.forequarterDryWeight2Kg)
    : n(dryValues?.totalDryWeightKg);
  const outputPreview = processingOutputs.reduce((total, output) => total + n(output?.totalWeightKg), 0);
  const processLoss = pct(processingInput, outputPreview);

  const sourceOptions = target && kindOf(target.meatCategory) === "beef"
    ? beefParts(target)
    : target && kindOf(target.meatCategory) === "chicken"
      ? (["WHOLE_BATCH"] as SourcePart[])
      : (["WHOLE_CARCASS"] as SourcePart[]);

  function processedFor(record: CarcassBatchRecord, part: SourcePart) {
    return (record.processingBatches || []).reduce((total, batch) => total + contribution(batch, part), 0);
  }

  function contribution(batch: ProcessingBatch, part: SourcePart) {
    return batch.sourceAllocations
      ? batch.sourceAllocations.filter((source) => source.sourcePart === part).reduce((total, source) => total + n(source.weightKg), 0)
      : batch.sourcePart === part ? processingOutputWeight(batch) : 0;
  }

  function availableFor(record: CarcassBatchRecord, part: SourcePart) {
    if ((record.quarterSales || []).some((sale) => sale.sourcePart === part)) return 0;
    return Math.max(0, sourceWeight(record, part) - processedFor(record, part));
  }

  function availableOutputWeight(output: Output) {
    return Math.max(
      0,
      n(output.totalWeightKg) -
        n(output.wholeSale?.weightKg) -
        (output.downstreamBatches || []).reduce(
          (total, batch) =>
            total +
            (batch.outputs || []).reduce(
              (batchTotal, downstreamOutput) =>
                batchTotal + n(downstreamOutput.totalWeightKg),
              0,
            ),
          0,
        ),
    );
  }

  async function loadLookups(categoryRecord?: CarcassBatchRecord) {
    const [productResponse, categoryResponse] = await Promise.all([
      categoryRecord
        ? api.get(`/api/admin/carcass-weights/${encodeURIComponent(categoryRecord.animalId)}/products`)
        : api.get("/api/admin/carcass-weights/products"),
      api.get("/api/admin/categories"),
    ]);
    const nextProducts = productResponse.data?.products || [];
    const nextCategories = categoryResponse.data?.categories || [];
    setProducts(nextProducts);
    setCategories(nextCategories);
    return { products: nextProducts as ProductOption[], categories: nextCategories as CategoryOption[] };
  }

  async function openNew() {
    if (openingNewRef.current) return;
    openingNewRef.current = true;
    setOpeningNew(true);
    try {
      const lookups = await loadLookups();
      setEditing(null);
      wetForm.resetFields();
      wetForm.setFieldsValue({
        meatCategoryId: lookups.categories[0]?.id || "",
        animalId: "",
        liveWeightDate: dayjs(),
        liveWeightKg: 0,
        beefConfiguration: "FULL_CARCASS",
        noHq: 2,
        batchQuantity: null,
        totalCarcassWeightKg: 0,
        hindquarterWeight1Kg: 0,
        hindquarterWeight2Kg: 0,
        forequarterWeight1Kg: 0,
        forequarterWeight2Kg: 0,
        fifthQuarterItems: [],
        notes: "",
      });
      setWetOpen(true);
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Failed to load the entry form");
    } finally {
      openingNewRef.current = false;
      setOpeningNew(false);
    }
  }

  async function openEdit(record: CarcassBatchRecord) {
    setSaving(true);
    try {
      await loadLookups();
      setEditing(record);
      wetForm.resetFields();
      wetForm.setFieldsValue({
        meatCategoryId: record.meatCategoryId || "",
        animalId: record.animalId,
        liveWeightDate: dayjs(record.liveWeightDate || record.weighedAt),
        liveWeightKg: n(record.liveWeightKg),
        beefConfiguration: inferBeefConfiguration(record),
        noHq: n(record.noHq),
        batchQuantity: record.batchQuantity,
        totalCarcassWeightKg: n(record.totalCarcassWeightKg),
        hindquarterWeight1Kg: n(record.hindquarterWeight1Kg),
        hindquarterWeight2Kg: n(record.hindquarterWeight2Kg),
        forequarterWeight1Kg: n(record.forequarterWeight1Kg),
        forequarterWeight2Kg: n(record.forequarterWeight2Kg),
        fifthQuarterItems: (record.dryWeights || []).filter((row) => row.product?.isFifthQuarter).map((row) => ({ productId: row.productId, totalWeightKg: n(row.totalWeightKg), packetCount: row.packetCount, notes: row.notes || "" })),
        notes: record.notes || "",
      });
      setWetOpen(true);
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Failed to load the entry");
    } finally {
      setSaving(false);
    }
  }

  async function saveWet() {
    const values = await wetForm.validateFields();
    setSaving(true);
    try {
      const selectedParts = new Set(beefConfigurationParts[values.beefConfiguration || "FULL_CARCASS"]);
      const quarterWeights = Object.fromEntries(
        beefQuarterFields.map(([name, , part]) => [name, selectedParts.has(part) ? n(values[name]) : 0]),
      );
      const payload = {
        ...values,
        ...(selectedKind === "beef" ? quarterWeights : {}),
        noHq:
          selectedKind === "beef"
            ? selectedParts.has("HINDQUARTER_2")
              ? 2
              : selectedParts.has("HINDQUARTER_1")
                ? 1
                : 0
            : 0,
        liveWeightDate: values.liveWeightDate.toISOString(),
        weighedAt: values.liveWeightDate.toISOString(),
        batchQuantity: values.batchQuantity || null,
        fifthQuarterItems: selectedKind === "beef" ? (values.fifthQuarterItems || []) : [],
      };
      if (editing) await api.put(`/api/admin/carcass-weights/wet/${editing.id}`, payload);
      else await api.post("/api/admin/carcass-weights/wet", payload);
      message.success(editing ? "Carcass record updated" : "Carcass record created");
      setWetOpen(false);
      setEditing(null);
      onReload();
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Could not save the record");
    } finally {
      setSaving(false);
    }
  }

  function openDry(record: CarcassBatchRecord) {
    setTarget(record);
    dryForm.resetFields();
    dryForm.setFieldsValue({
      weighedAt: dayjs(),
      hindquarterDryDate: record.hindquarterDryDate ? dayjs(record.hindquarterDryDate) : dayjs(),
      forequarterDryDate: record.forequarterDryDate ? dayjs(record.forequarterDryDate) : dayjs(),
      hindquarterDryWeight1Kg: n(record.hindquarterDryWeight1Kg) || null,
      hindquarterDryWeight2Kg: n(record.hindquarterDryWeight2Kg) || null,
      forequarterDryWeight1Kg: n(record.forequarterDryWeight1Kg) || null,
      forequarterDryWeight2Kg: n(record.forequarterDryWeight2Kg) || null,
      totalDryWeightKg: n(record.totalDryWeightKg) || null,
    });
    setDryOpen(true);
  }

  async function saveDry() {
    if (!target) return;
    const values = await dryForm.validateFields();
    setSaving(true);
    try {
      await api.post("/api/admin/carcass-weights/dry", {
        animalId: target.animalId,
        ...values,
        weighedAt: values.weighedAt.toISOString(),
        hindquarterDryDate: values.hindquarterDryDate?.toISOString() || null,
        forequarterDryDate: values.forequarterDryDate?.toISOString() || null,
      });
      message.success("Dry weights saved");
      setDryOpen(false);
      onReload();
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Could not save dry weights");
    } finally {
      setSaving(false);
    }
  }

  async function openProcessing(record: CarcassBatchRecord) {
    setSaving(true);
    try {
      await loadLookups(record);
      setTarget(record);
      setProcessingSourceOutput(null);
      setEditingProcessingBatch(null);
      const kind = kindOf(record.meatCategory);
      const parts: SourcePart[] = kind === "beef"
        ? beefParts(record)
        : kind === "chicken"
          ? ["WHOLE_BATCH"]
          : ["WHOLE_CARCASS"];
      const firstPart =
        parts.find((part) => availableFor(record, part) > 0.005) || parts[0];
      setProcessingErrors([]);
      processingForm.resetFields();
      processingForm.setFieldsValue({
        sourcePart: firstPart,
        sourceParts: [firstPart],
        sourceAllocations: [],
        processedAt: dayjs(),
        inputWeightKg: availableFor(record, firstPart),
        notes: "",
        outputs: [{ productId: "", totalWeightKg: 0, packetCount: 1 }],
      });
      setProcessingOpen(true);
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Could not load products");
    } finally {
      setSaving(false);
    }
  }

  async function openProcessFurther(record: CarcassBatchRecord, output: Output) {
    setSaving(true);
    try {
      await loadLookups(record);
      setTarget(record);
      setProcessingSourceOutput(output);
      setEditingProcessingBatch(null);
      setProcessingErrors([]);
      processingForm.resetFields();
      processingForm.setFieldsValue({
        processedAt: dayjs(),
        inputWeightKg: availableOutputWeight(output),
        notes: "",
        outputs: [{ productId: "", totalWeightKg: 0, packetCount: 1 }],
      });
      setProcessingOpen(true);
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Could not load products");
    } finally {
      setSaving(false);
    }
  }

  async function openEditProcessing(record: CarcassBatchRecord, batch: ProcessingBatch) {
    setSaving(true);
    try {
      await loadLookups(record);
      setTarget(record);
      setEditingProcessingBatch(batch);
      setProcessingSourceOutput(batch.sourceOutput || null);
      setProcessingErrors([]);
      processingForm.resetFields();
      processingForm.setFieldsValue({
        sourcePart: batch.sourcePart || undefined,
        sourceParts: batch.sourceAllocations?.map((source) => source.sourcePart) || (batch.sourcePart ? [batch.sourcePart] : []),
        sourceAllocations: batch.sourceAllocations || [],
        processedAt: dayjs(batch.processedAt),
        inputWeightKg: n(batch.inputWeightKg),
        notes: batch.notes || "",
        outputs: (batch.outputs || []).map((output) => ({
          productId: output.productId,
          totalWeightKg: n(output.totalWeightKg),
          packetCount: output.packetCount,
        })),
      });
      setProcessingOpen(true);
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Could not load processing batch");
    } finally {
      setSaving(false);
    }
  }

  async function saveProcessing() {
    if (!target) return;
    setProcessingErrors([]);
    let values: ProcessingForm;
    try {
      values = await processingForm.validateFields();
    } catch (error) {
      const fields = (error as { errorFields?: Array<{ name: Array<string | number>; errors: string[] }> } | null)?.errorFields;
      console.error("Processing form validation failed", fields ?? []);
      const errors = fields?.flatMap(({ name, errors }) =>
        errors.map(message => formatProcessingIssue(name, message)),
      );
      setProcessingErrors(errors?.length ? errors : ["Could not validate the form. Reopen it and try again."]);
      if (fields?.[0]) processingForm.scrollToField(fields[0].name, { focus: true });
      return;
    }

    const sourceAllocations = mixedSources ? values.sourceAllocations : undefined;
    const outputs = values.outputs ?? [];
    const finishedWeight = outputs.reduce((total, output) => total + n(output.totalWeightKg), 0);
    const inputWeight = n(values.inputWeightKg);
    const contributionWeight = (sourceAllocations ?? []).reduce((total, source) => total + n(source.weightKg), 0);
    const errors: string[] = [];
    if (!outputs.length) errors.push("Add at least one finished product.");
    if (finishedWeight > inputWeight + 0.005) {
      errors.push(`Finished products weigh ${kg(finishedWeight)}. Reduce their weight to ${kg(inputWeight)} or less.`);
    }
    if (sourceAllocations && Math.abs(contributionWeight - finishedWeight) > 0.005) {
      errors.push(`Quarter contributions total ${kg(contributionWeight)}. Adjust them to match the finished-product weight of ${kg(finishedWeight)}.`);
    }
    if (errors.length) {
      console.error("Processing weight validation failed", errors);
      setProcessingErrors(errors);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        processedAt: values.processedAt.toISOString(),
        notes: values.notes,
        outputs,
        sourceAllocations,
      };
      if (editingProcessingBatch) {
        await api.put(`/api/admin/carcass-weights/process/${editingProcessingBatch.id}`, payload);
      } else {
        await api.post("/api/admin/carcass-weights/process", {
          ...payload,
          inputWeightKg: values.inputWeightKg,
          ...(processingSourceOutput
            ? { sourceOutputId: processingSourceOutput.id }
            : { carcassBatchId: target.id, sourcePart: mixedSources ? undefined : (values.sourceParts?.[0] ?? values.sourcePart) }),
        });
      }
      message.success(editingProcessingBatch ? "Processing batch updated" : "Finished products added to stock");
      setProcessingOpen(false);
      setProcessingSourceOutput(null);
      setEditingProcessingBatch(null);
      onReload();
    } catch (error) {
      if (!isAxiosError(error)) console.error("Processing failed", error);
      setProcessingErrors(processingErrorMessages(error));
    } finally {
      setSaving(false);
    }
  }

  function openSale(record: CarcassBatchRecord) {
    setTarget(record);
    const available = beefParts(record).find((part) => availableFor(record, part) > 0.005);
    saleForm.resetFields();
    saleForm.setFieldsValue({ sourcePart: available || "HINDQUARTER_1", soldAt: dayjs(), buyer: "", salePrice: null, notes: "" });
    setSaleOpen(true);
  }

  async function saveSale() {
    if (!target) return;
    const values = await saleForm.validateFields();
    setSaving(true);
    try {
      await api.post("/api/admin/carcass-weights/quarter-sale", { ...values, carcassBatchId: target.id, soldAt: values.soldAt.toISOString() });
      message.success("Whole-quarter sale recorded without adding it to shop stock");
      setSaleOpen(false);
      onReload();
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Could not record sale");
    } finally {
      setSaving(false);
    }
  }

  function openProcessingOutputSale(record: CarcassBatchRecord, output: Output) {
    setTarget(record);
    setProcessingOutputForSale(output);
    processingOutputSaleForm.resetFields();
    processingOutputSaleForm.setFieldsValue({
      soldAt: dayjs(),
      buyer: "",
      salePrice: null,
      notes: "",
    });
    setProcessingOutputSaleOpen(true);
  }

  async function saveProcessingOutputSale() {
    if (!processingOutputForSale) return;
    const values = await processingOutputSaleForm.validateFields();
    setSaving(true);
    try {
      await api.post("/api/admin/carcass-weights/processing-output-sale", {
        ...values,
        sourceOutputId: processingOutputForSale.id,
        soldAt: values.soldAt.toISOString(),
      });
      message.success("Whole processing product sale recorded without adding it to shop stock");
      setProcessingOutputSaleOpen(false);
      setProcessingOutputForSale(null);
      onReload();
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Could not record whole-product sale");
    } finally {
      setSaving(false);
    }
  }

  async function reverseProcessing(id: string, force = false) {
    try {
      await api.delete(`/api/admin/carcass-weights/process/${id}`, {
        params: force ? { force: true } : undefined,
      });
      message.success(force ? "Processing force-reversed and remaining stock removed" : "Processing reversed and stock removed");
      onReload();
    } catch (error: any) {
      if (!force && error?.response?.data?.canForceReverse) {
        Modal.confirm({
          title: "Force reverse this processing batch?",
          content:
            "Some produced packets have already left stock. This will delete the processing record and remove any remaining packets without taking stock below zero.",
          okText: "Force Reverse",
          okButtonProps: { danger: true },
          cancelText: "Cancel",
          onOk: () => reverseProcessing(id, true),
        });
        return;
      }
      message.error(error?.response?.data?.error || "Could not reverse processing");
    }
  }

  async function reverseSale(id: string) {
    try {
      await api.delete(`/api/admin/carcass-weights/quarter-sale/${id}`);
      message.success("Whole-quarter sale removed");
      onReload();
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Could not remove sale");
    }
  }

  async function reverseProcessingOutputSale(id: string) {
    try {
      await api.delete(`/api/admin/carcass-weights/processing-output-sale/${id}`);
      message.success("Whole processing product sale removed");
      onReload();
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Could not remove whole-product sale");
    }
  }

  async function deleteRecord(id: string, force = false) {
    try {
      await api.delete(`/api/admin/carcass-weights/wet/${id}`, {
        params: force ? { force: true } : undefined,
      });
      message.success(force ? "Carcass and processing history deleted" : "Record deleted");
      onReload();
    } catch (error: any) {
      if (!force && error?.response?.data?.canForceDelete) {
        Modal.confirm({
          title: "Force delete this carcass?",
          content:
            "This permanently deletes the carcass, all of its processing history and recorded processing sales. Any remaining stock created from it will be removed without taking product stock below zero.",
          okText: "Force Delete",
          okButtonProps: { danger: true },
          cancelText: "Cancel",
          onOk: () => deleteRecord(id, true),
        });
        return;
      }
      message.error(error?.response?.data?.error || "Could not delete record");
    }
  }

  function shrinkage(record: CarcassBatchRecord) {
    const kind = kindOf(record.meatCategory);
    return kind === "beef" || kind === "lamb" || kind === "carcass" ? pct(record.totalCarcassWeightKg, dryTotal(record)) : null;
  }

  function overallProcessingLoss(record: CarcassBatchRecord) {
    const directBatches = (record.processingBatches || []).filter(
      (batch) => batch.sourcePart || batch.sourceAllocations?.length,
    );
    if (!directBatches.length) return null;
    const usedParts = [...new Set(directBatches.flatMap((batch) => batch.sourceAllocations?.map((source) => source.sourcePart) || [batch.sourcePart!]))];
    const sourceTotal = usedParts.reduce(
      (total, part) => total + sourceWeight(record, part),
      0,
    );
    const outputTotal = directBatches.reduce(
      (total, batch) =>
        total +
        (batch.outputs || []).reduce(
          (batchTotal, output) => batchTotal + n(output.totalWeightKg),
          0,
        ),
      0,
    );
    return pct(sourceTotal, outputTotal);
  }

  function cumulativeProcessingLoss(
    record: CarcassBatchRecord,
    batch: ProcessingBatch,
  ) {
    const history = processingHistory(record);
    if (batch.sourceAllocations) {
      return pct(batch.sourceAllocations.reduce((total, source) => total + sourceWeight(record, source.sourcePart), 0), batch.sourceAllocations.reduce((total, source) => total + processedFor(record, source.sourcePart), 0));
    }
    if (batch.sourcePart) {
      return pct(
        sourceWeight(record, batch.sourcePart),
        processedFor(record, batch.sourcePart),
      );
    }
    if (batch.sourceOutputId && batch.sourceOutput) {
      return pct(
        batch.sourceOutput.totalWeightKg,
        history
          .filter((item) => item.sourceOutputId === batch.sourceOutputId)
          .reduce((total, item) => total + processingOutputWeight(item), 0) +
          n(batch.sourceOutput.wholeSale?.weightKg),
      );
    }
    return pct(batch.inputWeightKg, processingOutputWeight(batch));
  }

  async function setCompleted(record: CarcassBatchRecord) {
    try {
      await api.patch(`/api/admin/carcass-weights/${record.id}/completion`, { completed: !record.completedAt });
      message.success(record.completedAt ? "Carcass moved to active" : "Carcass marked complete");
      onReload();
    } catch (error: any) {
      message.error(error?.response?.data?.error || "Could not update carcass status");
    }
  }

  const columns = useMemo(() => [
    {
      title: "Sheet / Tag or Batch",
      key: "tag",
      render: (_: unknown, record: CarcassBatchRecord) => (
        <div style={{ display: "grid", gap: 2 }}>
          <b>{record.slaughterSheetNumber ? `${record.slaughterSheetYear}-${String(record.slaughterSheetNumber).padStart(3, "0")}` : "Auto"}</b>
          <Text type="secondary">{kindOf(record.meatCategory) === "chicken" ? "Batch" : "Tag"}: {record.animalId}</Text>
        </div>
      ),
    },
    { title: "Animal", key: "animal", render: (_: unknown, record: CarcassBatchRecord) => record.meatCategory?.name || "—" },
    { title: "Quantity / form", key: "quantity", width: 170, render: (_: unknown, record: CarcassBatchRecord) => {
      const kind = kindOf(record.meatCategory);
      if (kind === "chicken") return record.batchQuantity || "—";
      if (kind === "beef") return beefConfigurationLabels[inferBeefConfiguration(record)];
      return "1 carcass";
    } },
    { title: "Wet carcass / batch", key: "wet", width: 150, render: (_: unknown, record: CarcassBatchRecord) => kg(record.totalCarcassWeightKg) },
    { title: "Dry weight", key: "dry", width: 130, render: (_: unknown, record: CarcassBatchRecord) => dryTotal(record) > 0 ? kg(dryTotal(record)) : <Text type="secondary">—</Text> },
    { title: "Shrinkage", key: "shrinkage", width: 110, render: (_: unknown, record: CarcassBatchRecord) => shrinkage(record) === null ? <Text type="secondary">—</Text> : <Tag color="blue">{pctText(shrinkage(record))}</Tag> },
    { title: "Processing loss", key: "loss", width: 130, render: (_: unknown, record: CarcassBatchRecord) => {
      const loss = overallProcessingLoss(record);
      if (loss === null) return <Text type="secondary">—</Text>;
      const differs = Math.abs(loss) > 0.01;
      return <Tag color={differs ? "red" : "green"}>{pctText(loss)}</Tag>;
    } },
    {
      title: "",
      key: "actions",
      width: 330,
      render: (_: unknown, record: CarcassBatchRecord) => canManage ? (
        <div className="aca-carcass-actions">
          <Button className="aca-carcass-actions__primary" type="primary" onClick={() => openProcessing(record)}>Process Products</Button>
          {(canEdit || dryTotal(record) <= 0) && (kindOf(record.meatCategory) === "beef" || kindOf(record.meatCategory) === "lamb" || kindOf(record.meatCategory) === "carcass") ? <Button onClick={() => openDry(record)}>Dry Weights</Button> : null}
          {kindOf(record.meatCategory) === "beef" ? <Button onClick={() => openSale(record)}>Sell Whole Quarter</Button> : null}
          <Button onClick={() => setCompleted(record)}>{record.completedAt ? "Reopen Carcass" : "Mark Complete"}</Button>
          {canEdit && <Button onClick={() => openEdit(record)}>Edit</Button>}
          {canEdit && <Popconfirm title="Delete this record?" onConfirm={() => deleteRecord(record.id)} okButtonProps={{ danger: true }}><Button danger>Delete</Button></Popconfirm>}
        </div>
      ) : null,
    },
  ], [canManage, canEdit, records]);

  const tagQuery = tagSearch.trim().toLowerCase();
  const matchingRecords = records.filter(record => record.animalId.toLowerCase().includes(tagQuery));
  const completedCount = matchingRecords.filter(record => record.completedAt).length;
  const visibleRecords = matchingRecords
    .filter(record => Boolean(record.completedAt) === (recordView === "completed"))
    .sort((a, b) => dayjs(b.weighedAt).valueOf() - dayjs(a.weighedAt).valueOf());

  return (
    <Card title="Carcass Weights" extra={canManage ? <Button type="primary" loading={openingNew} disabled={openingNew} onClick={openNew}>New Entry</Button> : null}>
      <Input
        allowClear
        aria-label="Search by tag or batch number"
        placeholder="Search by tag or batch number"
        prefix={<SearchOutlined />}
        value={tagSearch}
        onChange={event => setTagSearch(event.target.value)}
        style={{ width: "100%", maxWidth: 320 }}
      />
      <Tabs activeKey={recordView} onChange={setRecordView} items={[
        { key: "active", label: `Active (${matchingRecords.length - completedCount})` },
        { key: "completed", label: `Completed (${completedCount})` },
      ]} />
      <Table
        loading={loading}
        rowKey="id"
        dataSource={visibleRecords}
        locale={tagQuery ? { emptyText: "No matching tags or batch numbers in this tab" } : undefined}
        columns={columns as any}
        rowClassName={(record) =>
          Math.abs(overallProcessingLoss(record) || 0) > 0.01
            ? "aca-processing-loss-row"
            : ""
        }
        expandable={{
          expandedRowRender: (record: CarcassBatchRecord) => {
            const kind = kindOf(record.meatCategory);
            const fifthRows = (record.dryWeights || []).filter((row) => row.product?.isFifthQuarter);
            return (
              <div style={{ display: "grid", gap: 16 }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
                  <Card size="small"><Text type="secondary">Live weight</Text><div><b>{kg(record.liveWeightKg)}</b></div></Card>
                  <Card size="small"><Text type="secondary">Wet carcass / batch</Text><div><b>{kg(record.totalCarcassWeightKg)}</b></div></Card>
                  {kind === "chicken" ? <Card size="small"><Text type="secondary">Chickens in batch</Text><div><b>{record.batchQuantity || "—"}</b></div></Card> : null}
                  {kind === "beef" ? beefParts(record).map((part) => {
                    const wetMap: Record<string, unknown> = { HINDQUARTER_1: record.hindquarterWeight1Kg, HINDQUARTER_2: record.hindquarterWeight2Kg, FOREQUARTER_1: record.forequarterWeight1Kg, FOREQUARTER_2: record.forequarterWeight2Kg };
                    return <Card size="small" key={part}><Text type="secondary">{partLabels[part]}</Text><div><b>Wet {kg(wetMap[part])}</b></div><div>Dry {sourceWeight(record, part) ? kg(sourceWeight(record, part)) : "—"}</div><div>Shrinkage {pctText(sourceWeight(record, part) ? pct(wetMap[part], sourceWeight(record, part)) : null)}</div></Card>;
                  }) : null}
                  {(kind === "lamb" || kind === "carcass") ? <Card size="small"><Text type="secondary">Hung carcass</Text><div>Dry <b>{dryTotal(record) ? kg(dryTotal(record)) : "—"}</b></div><div>Shrinkage {pctText(shrinkage(record))}</div></Card> : null}
                </div>

                {kind === "beef" ? <div><Text strong>5th Quarter Products</Text><Table size="small" pagination={false} rowKey="id" dataSource={fifthRows} locale={{ emptyText: "No 5th quarter products recorded" }} columns={[
                  { title: "Product", render: (_: unknown, row: FifthQuarterRow) => row.product?.name || "—" },
                  { title: "Weight", dataIndex: "totalWeightKg", render: kg },
                  { title: "Packets", dataIndex: "packetCount" },
                  { title: "Notes", dataIndex: "notes", render: (value: string) => value || "—" },
                ]} /></div> : null}

                <div><Text strong>Processing History</Text><Table size="small" pagination={false} rowKey="id" dataSource={processingHistory(record)} rowClassName={(batch: ProcessingBatch) => Math.abs(cumulativeProcessingLoss(record, batch) || 0) > 0.01 ? "aca-processing-loss-row" : ""} locale={{ emptyText: "No products processed yet" }} expandable={{ expandedRowRender: (batch: ProcessingBatch) => <div style={{ display: "grid", gap: 10 }}><Text><b>Notes:</b> {batch.notes || "—"}</Text><Table size="small" pagination={false} rowKey="id" dataSource={batch.outputs || []} columns={[
                  { title: "Product", render: (_: unknown, output: Output) => output.product?.name || "—" },
                  { title: "Type", render: (_: unknown, output: Output) => output.product?.isForProcessing && !output.stockTracked ? <Tag color="orange">Process further</Tag> : <Tag color="green">Sellable stock</Tag> },
                  { title: "Processed weight", dataIndex: "totalWeightKg", render: kg },
                  { title: "Packets", dataIndex: "packetCount" },
                  { title: "Status", render: (_: unknown, output: Output) => output.wholeSale ? "Sold whole" : (output.downstreamBatches || []).length ? "Processed further" : "Available" },
                ]} /></div> }} columns={[
                  { title: "Source", render: (_: unknown, batch: ProcessingBatch) => batch.sourceOutput?.product?.name || (batch.sourceAllocations ? batch.sourceAllocations.map((source) => `${partLabels[source.sourcePart]} (${kg(source.weightKg)})`).join(" + ") : batch.sourcePart ? partLabels[batch.sourcePart] : "Legacy source") },
                  { title: "Date", dataIndex: "processedAt", render: (value: string) => dayjs(value).format("D MMM YYYY") },
                  { title: "Source weight", dataIndex: "inputWeightKg", render: kg },
                  { title: "Products", render: (_: unknown, batch: ProcessingBatch) => <Space wrap align="start">{(batch.outputs || []).map((output) => output.product?.isForProcessing && !output.stockTracked ? <div className="aca-processing-output" key={output.id}>
                    <Tag color={output.wholeSale ? "green" : "orange"}>{output.product?.name}: {output.wholeSale ? `${kg(output.wholeSale.weightKg)} sold whole` : `${kg(availableOutputWeight(output))} of ${kg(output.totalWeightKg)} available`}</Tag>
                    {output.wholeSale ? <Space size={4} wrap><Text type="secondary">Sold {dayjs(output.wholeSale.soldAt).format("D MMM YYYY")}{output.wholeSale.buyer ? ` to ${output.wholeSale.buyer}` : ""}</Text>{canEdit ? <Popconfirm title="Remove this whole-product sale?" onConfirm={() => reverseProcessingOutputSale(output.wholeSale!.id)}><Button size="small" danger>Remove Sale</Button></Popconfirm> : null}</Space> : canManage && availableOutputWeight(output) > 0.005 ? <Space size={4} wrap><Button size="small" type="primary" onClick={() => openProcessFurther(record, output)}>Process Further</Button><Button size="small" onClick={() => openProcessingOutputSale(record, output)}>Sell Whole</Button></Space> : null}
                  </div> : <Tag key={output.id}>{output.product?.name}: {output.packetCount} packs / {kg(output.totalWeightKg)}</Tag>)}</Space> },
                  { title: "% loss", render: (_: unknown, batch: ProcessingBatch) => {
                    const loss = cumulativeProcessingLoss(record, batch);
                    return <Tag color={Math.abs(loss || 0) > 0.01 ? "red" : "green"}>{pctText(loss)}</Tag>;
                  } },
                  { title: "", render: (_: unknown, batch: ProcessingBatch) => canEdit ? <Space size={6}><Button size="small" onClick={() => openEditProcessing(record, batch)}>Edit</Button><Popconfirm title="Reverse processing and remove its stock?" onConfirm={() => reverseProcessing(batch.id)}><Button danger size="small">Reverse</Button></Popconfirm></Space> : null },
                ]} /></div>

                {kind === "beef" ? <div><Text strong>Whole Quarter Sales (not shop stock)</Text><Table size="small" pagination={false} rowKey="id" dataSource={record.quarterSales || []} locale={{ emptyText: "No whole quarters sold" }} columns={[
                  { title: "Quarter", render: (_: unknown, sale: QuarterSale) => partLabels[sale.sourcePart] },
                  { title: "Weight", dataIndex: "weightKg", render: kg },
                  { title: "Sold", dataIndex: "soldAt", render: (value: string) => dayjs(value).format("D MMM YYYY") },
                  { title: "Buyer", dataIndex: "buyer", render: (value: string) => value || "—" },
                  { title: "Price", dataIndex: "salePrice", render: (value: unknown) => value === null || value === undefined ? "—" : `$${n(value).toFixed(2)}` },
                  { title: "", render: (_: unknown, sale: QuarterSale) => canEdit ? <Popconfirm title="Remove this sale record?" onConfirm={() => reverseSale(sale.id)}><Button danger size="small">Remove</Button></Popconfirm> : null },
                ]} /></div> : null}
              </div>
            );
          },
        }}
      />

      <Modal title={editing ? "Edit Carcass Entry" : "New Carcass Entry"} open={wetOpen} onCancel={() => setWetOpen(false)} onOk={saveWet} confirmLoading={saving} width={980} okText="Save">
        <Form form={wetForm} layout="vertical">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
            <Form.Item name="meatCategoryId" label="Animal" rules={[{ required: true }]}><Select disabled={!!editing} options={categories.map((category) => ({ value: category.id, label: category.name }))} onChange={() => wetForm.setFieldValue("fifthQuarterItems", [])} /></Form.Item>
            <Form.Item name="animalId" label={selectedKind === "chicken" ? "Batch Number" : selectedKind === "beef" ? "Tag / Carcass Reference" : "Tag Number"} rules={[{ required: true }]}><Input disabled={!!editing} /></Form.Item>
            <Form.Item name="liveWeightDate" label={selectedKind === "beef" ? "Slaughter / Received Date" : "Weight Date"} rules={[{ required: true }]}><DatePicker style={{ width: "100%" }} /></Form.Item>
            <Form.Item name="liveWeightKg" label={selectedKind === "chicken" ? "Live Batch Weight (kg)" : selectedKind === "beef" ? "Live Weight (kg, use 0 for bought-in meat)" : "Live Weight (kg)"} rules={[{ required: true }]}><InputNumber min={0} step={0.1} style={{ width: "100%" }} /></Form.Item>
            {selectedKind === "chicken" ? <Form.Item name="batchQuantity" label="Number of Chickens" rules={[{ required: true }]}><InputNumber min={1} step={1} style={{ width: "100%" }} /></Form.Item> : null}
            {selectedKind === "beef" ? <Form.Item name="beefConfiguration" label="Carcass Form" rules={[{ required: true }]}><Select options={(Object.keys(beefConfigurationLabels) as BeefConfiguration[]).map((value) => ({ value, label: beefConfigurationLabels[value] }))} onChange={(configuration: BeefConfiguration) => { const active = new Set(beefConfigurationParts[configuration]); const cleared = Object.fromEntries(beefQuarterFields.filter(([, , part]) => !active.has(part)).map(([name]) => [name, 0])); wetForm.setFieldsValue(cleared); }} /></Form.Item> : null}
          </div>

          {selectedKind === "beef" ? <>
            <Divider titlePlacement="start">Wet Quarter Weights</Divider>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
              {beefQuarterFields.filter(([, , part]) => beefConfigurationParts[beefConfiguration].includes(part)).map(([name, label]) => <Form.Item key={name} name={name} label={`${label} Wet Weight (kg)`} rules={[{ required: true, message: `Enter the ${label.toLowerCase()} weight` }]}><InputNumber min={0.01} step={0.1} style={{ width: "100%" }} /></Form.Item>)}
            </div>
          </> : <Form.Item name="totalCarcassWeightKg" label={selectedKind === "chicken" ? "Whole Portioned Batch Starting Weight (kg)" : "Whole Carcass Weight (kg)"} rules={[{ required: true }]}><InputNumber min={0.01} step={0.1} style={{ width: "100%" }} /></Form.Item>}

          <Card size="small"><Space size="large" wrap><Text><b>Carcass / batch:</b> {kg(wetCarcassPreview)}</Text>{selectedKind === "beef" ? <Text><b>5th quarter:</b> {kg(fifthPreview)}</Text> : null}</Space></Card>

          {selectedKind === "beef" ? <>
            <Divider titlePlacement="start">5th Quarter Products</Divider>
            <Form.List name="fifthQuarterItems">
              {(fields, { add, remove }) => <div style={{ display: "grid", gap: 10 }}>
                {fields.map((field) => {
                  const selectedIds = (wetForm.getFieldValue("fifthQuarterItems") || []).map((item: FifthQuarterItem) => item?.productId);
                  return <Card key={field.key} size="small"><div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr auto", gap: 10 }}>
                    <Form.Item {...field} name={[field.name, "productId"]} label="Product" rules={[{ required: true }]}><Select showSearch optionFilterProp="label" options={fifthProducts.filter((product) => !selectedIds.includes(product.id) || wetForm.getFieldValue(["fifthQuarterItems", field.name, "productId"]) === product.id).map((product) => ({ value: product.id, label: productOptionLabel(product) }))} /></Form.Item>
                    <Form.Item {...field} name={[field.name, "totalWeightKg"]} label="Weight (kg)" rules={[{ required: true }]}><InputNumber min={0} step={0.1} style={{ width: "100%" }} /></Form.Item>
                    <Form.Item {...field} name={[field.name, "packetCount"]} label="Packets" rules={[{ required: true }]}><InputNumber min={0} step={1} style={{ width: "100%" }} /></Form.Item>
                    <Button danger style={{ marginTop: 30 }} onClick={() => remove(field.name)}>Remove</Button>
                  </div><Form.Item {...field} name={[field.name, "notes"]} label="Notes" style={{ marginBottom: 0 }}><Input /></Form.Item></Card>;
                })}
                <Button onClick={() => add({ productId: "", totalWeightKg: 0, packetCount: 0, notes: "" })}>Add Another 5th Quarter Product</Button>
                {fifthProducts.length === 0 ? <Text type="secondary">Create products marked “5th quarter” in this animal category to select them here.</Text> : null}
              </div>}
            </Form.List>
          </> : null}
          <Form.Item name="notes" label="Notes" style={{ marginTop: 16 }}><Input.TextArea rows={3} /></Form.Item>
        </Form>
      </Modal>

      <Modal title={`Dry Weights — ${target?.animalId || ""}`} open={dryOpen} onCancel={() => setDryOpen(false)} onOk={saveDry} confirmLoading={saving} okText="Save Dry Weights" width={800}>
        <Form form={dryForm} layout="vertical">
          <Form.Item name="weighedAt" label="Dry Weight Date" rules={[{ required: true }]}><DatePicker style={{ width: "100%" }} /></Form.Item>
          {target && kindOf(target.meatCategory) === "beef" ? <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
              {beefParts(target).some((part) => part.startsWith("HINDQUARTER")) ? <Form.Item name="hindquarterDryDate" label="Hindquarter Dry Date"><DatePicker style={{ width: "100%" }} /></Form.Item> : null}
              {beefParts(target).some((part) => part.startsWith("FOREQUARTER")) ? <Form.Item name="forequarterDryDate" label="Forequarter Dry Date"><DatePicker style={{ width: "100%" }} /></Form.Item> : null}
              {beefDryQuarterFields.filter(([, , part]) => beefParts(target).includes(part)).map(([name, label, , wetName]) => { const wet = target[wetName]; return <Form.Item key={name} name={name} label={`${label} Dry Weight (wet: ${kg(wet)})`} rules={[{ required: true }]}><InputNumber min={0.01} max={n(wet)} step={0.1} style={{ width: "100%" }} /></Form.Item>; })}
            </div>
          </> : <Form.Item name="totalDryWeightKg" label={`Dry Carcass Weight (wet: ${kg(target?.totalCarcassWeightKg)})`} rules={[{ required: true }]}><InputNumber min={0.01} max={n(target?.totalCarcassWeightKg)} step={0.1} style={{ width: "100%" }} /></Form.Item>}
          <Card size="small"><Space size="large"><Text><b>Dry total:</b> {kg(dryPreview)}</Text><Text><b>Shrinkage:</b> {pctText(pct(target?.totalCarcassWeightKg, dryPreview))}</Text></Space></Card>
        </Form>
      </Modal>

      <Modal title={`${editingProcessingBatch ? "Edit Processing Batch" : processingSourceOutput ? `Process ${processingSourceOutput.product?.name || "Processing Product"} Further` : "Process Products"} — ${target?.animalId || ""}`} open={processingOpen} onCancel={() => { setProcessingOpen(false); setProcessingSourceOutput(null); setEditingProcessingBatch(null); }} onOk={saveProcessing} confirmLoading={saving} okText={editingProcessingBatch ? "Save Changes" : "Process and Add Stock"} width={900}>
        <Form form={processingForm} layout="vertical" onValuesChange={() => {
          if (processingErrors.length) setProcessingErrors([]);
        }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
            {processingSourceOutput ? <Card size="small"><Text type="secondary">Processing product source</Text><div><b>{processingSourceOutput.product?.name}</b></div><div>{editingProcessingBatch ? `${kg(editingProcessingBatch.inputWeightKg)} used` : `${kg(availableOutputWeight(processingSourceOutput))} available`}</div></Card> : <Form.Item name="sourceParts" label="Cut From" rules={[{ required: true, message: "Select at least one source" }]} extra="Select multiple quarters to combine them in the same packet.">
              <Select mode="multiple" disabled={Boolean(editingProcessingBatch)} options={target ? sourceOptions.map((part) => ({ value: part, label: `${partLabels[part]} — ${kg(availableFor(target, part))} remaining`, disabled: availableFor(target, part) <= 0.005 })) : []} onChange={(parts: SourcePart[]) => {
                if (!target) return;
                processingForm.setFieldsValue({ sourcePart: parts[0], inputWeightKg: parts.reduce((total, part) => total + availableFor(target, part), 0), sourceAllocations: parts.map((part) => ({ sourcePart: part, weightKg: allocations.find((source) => source.sourcePart === part)?.weightKg || 0 })) });
              }} />
            </Form.Item>}
            <Form.Item name="processedAt" label="Processing Date" rules={[{ required: true, message: "Choose the processing date." }]}><DatePicker style={{ width: "100%" }} /></Form.Item>
            <Form.Item name="inputWeightKg" label={target && kindOf(target.meatCategory) === "beef" && !processingSourceOutput ? "Remaining Source Weight (kg)" : "Source Weight Used (kg)"} rules={[
              { required: true, message: "Enter the source weight used." },
              { type: "number", min: 0.01, message: processingSourceOutput ? "Enter at least 0.01 kg." : "Select a source with weight remaining. If its dry weight is missing, record it first." },
            ]} extra={editingProcessingBatch ? "The original processing source and input weight stay locked; edit the resulting products below." : target && kindOf(target.meatCategory) === "beef" && !processingSourceOutput ? "Total remaining weight of the selected quarters. Enter the weight contributed by each quarter below." : undefined}><InputNumber min={0.01} max={processingSourceOutput && !editingProcessingBatch ? availableOutputWeight(processingSourceOutput) : undefined} step={0.1} disabled={Boolean(editingProcessingBatch) || !processingSourceOutput} style={{ width: "100%" }} /></Form.Item>
          </div>
          {mixedSources && !processingSourceOutput ? <>
            <Text type="secondary">Enter each quarter’s contribution to the finished products. For one mixed packet, enter it once below with the combined weight. Contributions must total the finished-product weight.</Text>
            <Form.List name="sourceAllocations">{(fields) => <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
              {fields.map((field) => {
                const part = allocations[field.name]?.sourcePart;
                const available = target && part ? availableFor(target, part) + (editingProcessingBatch ? contribution(editingProcessingBatch, part) : 0) : 0;
                return <div key={field.key}><Form.Item name={[field.name, "sourcePart"]} hidden><Input /></Form.Item><Form.Item name={[field.name, "weightKg"]} label={`${partLabels[part] || "Quarter"} contribution (kg)`} rules={[{ required: true }, { type: "number", min: 0.01, max: available }]} extra={`${kg(available)} available`}><InputNumber min={0.01} max={available} step={0.01} precision={2} style={{ width: "100%" }} /></Form.Item></div>;
              })}
            </div>}</Form.List>
          </> : null}
          <Divider titlePlacement="start">Products Cut From This Source</Divider>
          <Form.List name="outputs">{(fields, { add, remove }) => <div style={{ display: "grid", gap: 10 }}>
            {fields.map((field) => {
              const chosenProductId = processingForm.getFieldValue(["outputs", field.name, "productId"]);
              const chosenProduct = outputProducts.find((product) => product.id === chosenProductId);
              const trackedOutput = editingProcessingBatch?.outputs?.find((output) => output.productId === chosenProductId);
              const processingOnly = trackedOutput ? !trackedOutput.stockTracked : Boolean(chosenProduct?.isForProcessing);
              return <Card key={field.key} size="small"><div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr auto", gap: 10 }}>
              <Form.Item {...field} name={[field.name, "productId"]} label="Product" rules={[{ required: true }]}><Select showSearch optionFilterProp="label" options={outputProducts.filter((product) => product.id !== processingSourceOutput?.productId).map((product) => ({ value: product.id, label: `${productOptionLabel(product)}${product.isForProcessing ? " — process further later" : ""}` }))} onChange={(productId) => { const product = outputProducts.find((candidate) => candidate.id === productId); processingForm.setFieldValue(["outputs", field.name, "packetCount"], product?.isForProcessing ? 0 : Math.max(1, n(processingForm.getFieldValue(["outputs", field.name, "packetCount"])))); }} /></Form.Item>
              <Form.Item {...field} name={[field.name, "totalWeightKg"]} label="Processed Weight (kg)" rules={[
                { required: true, message: "Enter the processed weight." },
                { type: "number", min: 0.01, message: "Enter at least 0.01 kg." },
              ]}><InputNumber min={0.01} step={0.1} style={{ width: "100%" }} /></Form.Item>
              <Form.Item {...field} name={[field.name, "packetCount"]} label={processingOnly ? "Packets (not shop stock)" : "Sellable Packets"} rules={[
                { required: true, message: "Enter the packet count." },
                { type: "integer", min: processingOnly ? 0 : 1, message: processingOnly ? "Enter 0 or a whole number of packets." : "Enter at least 1 packet as a whole number." },
              ]}><InputNumber min={processingOnly ? 0 : 1} step={1} disabled={processingOnly} style={{ width: "100%" }} /></Form.Item>
              <Button danger disabled={fields.length === 1} style={{ marginTop: 30 }} onClick={() => remove(field.name)}>Remove</Button>
            </div>{processingOnly ? <Text type="secondary">This weight stays available here and can be converted later with “Process Further”; it is not added to the shop.</Text> : null}</Card>})}
            <Button onClick={() => add({ productId: "", totalWeightKg: 0, packetCount: 1 })}>Add Another Product</Button>
          </div>}</Form.List>
          <Form.Item name="notes" label="Notes" style={{ marginTop: 12 }}><Input.TextArea rows={2} /></Form.Item>
          <Card size="small" className={outputPreview > 0.005 && Math.abs(n(processingInput) - outputPreview) > 0.005 ? "aca-processing-loss-card" : ""}><Space size="large" wrap><Text><b>Source:</b> {kg(processingInput)}</Text><Text><b>Products:</b> {kg(outputPreview)}</Text><Text type={Math.abs(n(processingInput) - outputPreview) > 0.005 ? "danger" : undefined}><b>Loss:</b> {kg(Math.max(0, n(processingInput) - outputPreview))} ({pctText(processLoss)})</Text></Space></Card>
          {processingErrors.length > 0 && (
            <Alert
              type="error"
              showIcon
              style={{ marginTop: 12 }}
              title={processingErrors[0]}
              description={processingErrors.length > 1 ? (
                <ul style={{ margin: 0, paddingInlineStart: 20 }}>
                  {processingErrors.slice(1).map((error, index) => <li key={index}>{error}</li>)}
                </ul>
              ) : undefined}
            />
          )}
        </Form>
      </Modal>

      <Modal title={`Sell Whole Beef Quarter — ${target?.animalId || ""}`} open={saleOpen} onCancel={() => setSaleOpen(false)} onOk={saveSale} confirmLoading={saving} okText="Record Sale" width={650}>
        <Form form={saleForm} layout="vertical">
          <Form.Item name="sourcePart" label="Quarter" rules={[{ required: true }]}><Select options={target ? beefParts(target).map((part) => ({ value: part, label: `${partLabels[part]} — ${kg(sourceWeight(target, part))}`, disabled: availableFor(target, part) <= 0.005 })) : []} /></Form.Item>
          <Form.Item name="soldAt" label="Sale Date" rules={[{ required: true }]}><DatePicker style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="buyer" label="Buyer"><Input /></Form.Item>
          <Form.Item name="salePrice" label="Sale Price ($)"><InputNumber min={0} step={0.01} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="notes" label="Notes"><Input.TextArea rows={2} /></Form.Item>
          <Text type="secondary">This records a direct whole-quarter sale. It does not create a shop product or change shop stock.</Text>
        </Form>
      </Modal>

      <Modal
        title={`Sell Whole ${processingOutputForSale?.product?.name || "Processing Product"} — ${target?.animalId || ""}`}
        open={processingOutputSaleOpen}
        onCancel={() => {
          setProcessingOutputSaleOpen(false);
          setProcessingOutputForSale(null);
        }}
        onOk={saveProcessingOutputSale}
        confirmLoading={saving}
        okText="Record Sale"
        width={650}
      >
        <Form form={processingOutputSaleForm} layout="vertical">
          <Card size="small" style={{ marginBottom: 12 }}>
            <Text type="secondary">Whole remaining product weight</Text>
            <div><b>{processingOutputForSale ? kg(availableOutputWeight(processingOutputForSale)) : "—"}</b></div>
          </Card>
          <Form.Item name="soldAt" label="Sale Date" rules={[{ required: true }]}><DatePicker style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="buyer" label="Buyer"><Input /></Form.Item>
          <Form.Item name="salePrice" label="Sale Price ($)"><InputNumber min={0} step={0.01} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="notes" label="Notes"><Input.TextArea rows={2} /></Form.Item>
          <Text type="secondary">This sells the product’s entire remaining weight directly. It is not added to shop stock and cannot be processed further unless the sale is removed.</Text>
        </Form>
      </Modal>
    </Card>
  );
}
