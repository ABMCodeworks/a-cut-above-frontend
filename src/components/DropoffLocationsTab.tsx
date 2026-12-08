// DeliveryLocationsTab.tsx
import React, { useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import {
  Button,
  Card,
  Checkbox,
  DatePicker,
  TimePicker,
  Drawer,
  Form,
  Grid,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  message,
  Empty,
  Divider,
} from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { api } from "../api/client";

const { Text } = Typography;
const { useBreakpoint } = Grid;

export type DeliverySchedule = {
  id: string;
  cutoffDate: string;
  deliveryDate: string;
  dropoffLocationId: string;
  _count?: { orders: number };
};

export type DeliveryLocation = {
  id: string;
  name: string;
  description?: string | null;
  sortOrder: number;
  isActive: boolean;
  minimumOrderValue: number;
  minimumOrderAppliesToWholesale: boolean;
  requiresPersonalAddress: boolean;
  schedules?: DeliverySchedule[];
};

type LocationFormValues = {
  name: string;
  description?: string;
  isActive: boolean;
  minimumOrderValue: number;
  minimumOrderAppliesToWholesale: boolean;
  requiresPersonalAddress: boolean;
};

type ScheduleFormValues = {
  cutoffDate: dayjs.Dayjs;
  cutoffTime: dayjs.Dayjs;
  deliveryDate: dayjs.Dayjs;
};

function fmtDate(dt?: string | null) {
  if (!dt) return "—";
  const d = dayjs(dt);
  return d.isValid() ? d.format("ddd, D MMM YYYY, HH:mm") : "—";
}

// ─── Schedule List for a location ────────────────────────────────────────────

function ScheduleList({
  location,
  onChanged,
  canManage,
}: {
  location: DeliveryLocation;
  onChanged: () => void;
  canManage: boolean;
}) {
  const [schedules, setSchedules] = useState<DeliverySchedule[]>([]);
  const [loadingSchedules, setLoadingSchedules] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addForm] = Form.useForm<ScheduleFormValues>();
  const [saving, setSaving] = useState(false);
  const [extending, setExtending] = useState<DeliverySchedule | null>(null);
  const [extendForm] = Form.useForm<ScheduleFormValues>();
  const [extendingSaving, setExtendingSaving] = useState(false);

  function openExtend(schedule: DeliverySchedule) {
    extendForm.resetFields();
    extendForm.setFieldsValue({ cutoffDate: dayjs(schedule.cutoffDate), cutoffTime: dayjs(schedule.cutoffDate), deliveryDate: dayjs(schedule.deliveryDate) });
    setExtending(schedule);
  }

  async function extendSchedule() {
    const values = await extendForm.validateFields();
    if (!extending || extendingSaving) return;
    setExtendingSaving(true);
    try {
      await api.patch(`/api/admin/delivery-schedules/${extending.id}/extend`, {
        cutoffDate: values.cutoffDate.hour(values.cutoffTime.hour()).minute(values.cutoffTime.minute()).second(0).millisecond(0).toISOString(),
        deliveryDate: values.deliveryDate.toISOString(),
        expectedCutoffDate: extending.cutoffDate,
        expectedDeliveryDate: extending.deliveryDate,
      });
      message.success("Ordering schedule extended");
      setExtending(null);
      await loadSchedules();
      onChanged();
    } catch (e: any) {
      message.error(e?.response?.data?.error || "Failed to extend schedule");
      if (e?.response?.status === 409 || e?.response?.status === 404) {
        setExtending(null);
        await loadSchedules();
      }
    } finally { setExtendingSaving(false); }
  }


  async function loadSchedules() {
    setLoadingSchedules(true);
    try {
      const res = await api.get(
        `/api/admin/dropoff-locations/${location.id}/schedules`,
      );
      setSchedules(res.data?.schedules || []);
    } catch {
      message.error("Failed to load schedules");
    } finally {
      setLoadingSchedules(false);
    }
  }

  useEffect(() => {
    loadSchedules();
  }, [location.id]);

  async function addSchedule() {
    const values = await addForm.validateFields();
    setSaving(true);
    try {
      await api.post(`/api/admin/dropoff-locations/${location.id}/schedules`, {
        cutoffDate: values.cutoffDate.hour(values.cutoffTime.hour()).minute(values.cutoffTime.minute()).second(0).millisecond(0).toISOString(),
        deliveryDate: values.deliveryDate.toISOString(),
      });
      message.success("Schedule added");
      addForm.resetFields();
      setAddOpen(false);
      await loadSchedules();
      onChanged();
    } catch (e: any) {
      message.error(e?.response?.data?.error || "Failed to add schedule");
    } finally {
      setSaving(false);
    }
  }

  async function deleteSchedule(id: string) {
    try {
      await api.delete(`/api/admin/delivery-schedules/${id}`);
      message.success("Schedule deleted");
      await loadSchedules();
      onChanged();
    } catch (e: any) {
      message.error(e?.response?.data?.error || "Failed to delete schedule");
    }
  }

  const columns = [
    {
      title: "Cut-off date",
      dataIndex: "cutoffDate",
      render: (v: string) => fmtDate(v),
    },
    {
      title: "Delivery date",
      dataIndex: "deliveryDate",
      render: (v: string) => fmtDate(v),
    },
    {
      title: "Orders",
      key: "orders",
      width: 80,
      render: (_: any, r: DeliverySchedule) => (
        <Tag color="blue">{r._count?.orders ?? 0}</Tag>
      ),
    },
    {
      title: "",
      key: "actions",
      width: 150,
      render: (_: any, r: DeliverySchedule) => (
        <Space wrap>
        <Button size="small" disabled={!canManage} onClick={() => openExtend(r)}>Extend</Button>
        <Popconfirm
          title="Delete this schedule?"
          description={
            (r._count?.orders ?? 0) > 0
              ? `${r._count?.orders} order(s) will be unlinked.`
              : "This cannot be undone."
          }
          onConfirm={() => deleteSchedule(r.id)}
          okButtonProps={{ danger: true }}
          okText="Delete"
        >
          <Button danger size="small">
            Delete
          </Button>
        </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <Table
        rowKey="id"
        size="small"
        loading={loadingSchedules}
        dataSource={schedules}
        columns={columns as any}
        pagination={false}
        locale={{
          emptyText: (
            <Empty
              description="No schedules yet"
              image={Empty.PRESENTED_IMAGE_SIMPLE}
            />
          ),
        }}
      />

      <Modal
        title={`Extend ordering — ${location.name}`}
        open={!!extending}
        onCancel={() => { if (!extendingSaving) setExtending(null); }}
        onOk={extendSchedule}
        okText="Extend schedule"
        confirmLoading={extendingSaving}
        cancelButtonProps={{ disabled: extendingSaving }}
        closable={!extendingSaving}
        maskClosable={!extendingSaving}
      >
        <Typography.Paragraph>
          Current cut-off: <strong>{fmtDate(extending?.cutoffDate)}</strong>.
          Choose a later cut-off to keep accepting orders. Existing orders stay on this schedule.
        </Typography.Paragraph>
        <Form form={extendForm} layout="vertical" disabled={extendingSaving}>
          <Form.Item name="cutoffDate" label="New ordering cut-off date" dependencies={["cutoffTime"]} rules={[
            { required: true, message: "Select the new cut-off" },
            { validator: async (_, value) => {
              const time = extendForm.getFieldValue("cutoffTime");
              const cutoff = value && time ? value.hour(time.hour()).minute(time.minute()).second(0) : value;
              if (cutoff && (!cutoff.isAfter(dayjs()) || !cutoff.isAfter(dayjs(extending?.cutoffDate)))) {
                throw new Error("Choose a future time later than the current cut-off");
              }
            } },
          ]}>
            <DatePicker format="ddd, D MMM YYYY" style={{ width: "100%" }} disabledDate={date => date.isBefore(dayjs(), "day")} />
          </Form.Item>
          <Form.Item name="cutoffTime" label="Cut-off time" rules={[{ required: true, message: "Select a cut-off time" }]}>
            <TimePicker format="HH:mm" minuteStep={5} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="deliveryDate" label="Delivery date" dependencies={["cutoffDate", "cutoffTime"]}
            extra="Keep the delivery date or move it later. Changes apply to every order on this schedule."
            rules={[
              { required: true, message: "Select the delivery date" },
              { validator: async (_, value) => {
                const date = extendForm.getFieldValue("cutoffDate");
                const time = extendForm.getFieldValue("cutoffTime");
                const cutoff = date && time ? date.hour(time.hour()).minute(time.minute()).second(0) : date;
                if (value && ((cutoff && value.isBefore(cutoff)) || value.isBefore(dayjs(extending?.deliveryDate)))) {
                  throw new Error("Delivery must be on or after the new cut-off and cannot move earlier");
                }
              } },
            ]}>
            <DatePicker showTime={{ format: "HH:mm" }} format="ddd, D MMM YYYY, HH:mm" style={{ width: "100%" }} />
          </Form.Item>
        </Form>
      </Modal>

      {!addOpen ? (
        <Button
          icon={<PlusOutlined />}
          size="small"
          style={{ marginTop: 10 }}
          onClick={() => setAddOpen(true)}
        >
          Add schedule
        </Button>
      ) : (
        <div
          style={{
            marginTop: 12,
            padding: 12,
            background: "#fafafa",
            borderRadius: 6,
            border: "1px solid #f0f0f0",
          }}
        >
          <Text strong style={{ display: "block", marginBottom: 8 }}>
            New schedule
          </Text>
          <Form form={addForm} layout="vertical">
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 12,
              }}
            >
              <Form.Item
                name="cutoffDate"
                label="Cut-off date"
                rules={[{ required: true, message: "Required" }]}
                style={{ marginBottom: 8 }}
              >
                <DatePicker
                  format="ddd, D MMM YYYY"
                  style={{ width: "100%" }}
                  placeholder="Select cut-off date"
                  disabledDate={(c) => c && c.isBefore(dayjs().startOf("day"))}
                />
              </Form.Item>

              <Form.Item name="cutoffTime" label="Cut-off time" rules={[{ required: true, message: "Select a cut-off time" }]}>
                <TimePicker format="HH:mm" minuteStep={5} style={{ width: "100%" }} />
              </Form.Item>
              <Form.Item
                name="deliveryDate"
                label="Delivery date"
                dependencies={["cutoffDate", "cutoffTime"]}
                rules={[
                  { required: true, message: "Required" },
                  {
                    validator: async (_, value) => {
                      if (!value) return;
                      const date = addForm.getFieldValue("cutoffDate");
                      const time = addForm.getFieldValue("cutoffTime");
                      const cutoff = date && time ? date.hour(time.hour()).minute(time.minute()).second(0) : date;
                      if (cutoff && value.isBefore(cutoff)) {
                        throw new Error("Must be on or after cut-off");
                      }
                    },
                  },
                ]}
                style={{ marginBottom: 8 }}
              >
                <DatePicker
                  showTime={{ format: "HH:mm" }}
                  format="ddd, D MMM YYYY, HH:mm"
                  style={{ width: "100%" }}
                  placeholder="Select delivery date and time"
                  disabledDate={(c) => {
                    if (!c) return false;
                    if (c.isBefore(dayjs().startOf("day"))) return true;
                    const cutoff = addForm.getFieldValue("cutoffDate");
                    if (cutoff && c.isBefore(cutoff, "day")) return true;
                    return false;
                  }}
                />
              </Form.Item>
            </div>

            <Space>
              <Button
                type="primary"
                size="small"
                onClick={addSchedule}
                loading={saving}
              >
                Save
              </Button>
              <Button
                size="small"
                onClick={() => {
                  setAddOpen(false);
                  addForm.resetFields();
                }}
              >
                Cancel
              </Button>
            </Space>
          </Form>
        </div>
      )}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function DeliveryLocationsTab({
  loading,
  onReload,
  canManage,
}: {
  loading: boolean;
  onReload: () => void;
  canManage: boolean;
}) {
  const screens = useBreakpoint();
  const isMobile = !screens.md;

  const [rows, setRows] = useState<DeliveryLocation[]>([]);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [editingLocation, setEditingLocation] =
    useState<DeliveryLocation | null>(null);
  const [locationForm] = Form.useForm<LocationFormValues>();
  const [schedulesModalLocation, setSchedulesModalLocation] =
    useState<DeliveryLocation | null>(null);

  async function load() {
    try {
      const res = await api.get("/api/admin/dropoff-locations");
      setRows(res.data?.locations || []);
    } catch (e: any) {
      message.error(
        e?.response?.data?.error || "Failed to load delivery locations",
      );
      setRows([]);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function reloadAll() {
    await load();
    onReload();
  }

  function openCreate() {
    setEditingLocation(null);
    locationForm.resetFields();
    locationForm.setFieldsValue({
      name: "",
      description: "",
      isActive: true,
      minimumOrderValue: 0,
      minimumOrderAppliesToWholesale: false,
      requiresPersonalAddress: false,
    });
    setLocationModalOpen(true);
  }

  function openEditLocation(r: DeliveryLocation) {
    setEditingLocation(r);
    locationForm.resetFields();
    locationForm.setFieldsValue({
      name: r.name,
      description: r.description || "",
      isActive: r.isActive,
      minimumOrderValue: Number(r.minimumOrderValue || 0),
      minimumOrderAppliesToWholesale: Boolean(
        r.minimumOrderAppliesToWholesale,
      ),
      requiresPersonalAddress: r.requiresPersonalAddress,
    });
    setLocationModalOpen(true);
  }

  async function saveLocation() {
    const values = await locationForm.validateFields();
    const payload = {
      name: values.name,
      description: values.description || "",
      isActive: values.isActive ?? true,
      minimumOrderValue: Number(values.minimumOrderValue || 0),
      minimumOrderAppliesToWholesale:
        values.minimumOrderAppliesToWholesale ?? false,
      requiresPersonalAddress: values.requiresPersonalAddress ?? false,
    };

    try {
      if (editingLocation) {
        await api.put(
          `/api/admin/dropoff-locations/${editingLocation.id}`,
          payload,
        );
        message.success("Delivery location updated");
      } else {
        await api.post(`/api/admin/dropoff-locations`, payload);
        message.success("Delivery location created");
      }
      setLocationModalOpen(false);
      await reloadAll();
    } catch (e: any) {
      message.error(e?.response?.data?.error || "Save failed");
    }
  }

  async function deleteLocation(id: string) {
    try {
      await api.delete(`/api/admin/dropoff-locations/${id}`);
      message.success("Deleted");
      await reloadAll();
    } catch (e: any) {
      message.error(e?.response?.data?.error || "Failed to delete");
    }
  }

  async function move(id: string, direction: "up" | "down") {
    const list = rows
      .slice()
      .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0));

    const idx = list.findIndex((r) => r.id === id);
    if (idx === -1) return;
    const swapWith = direction === "up" ? idx - 1 : idx + 1;
    if (swapWith < 0 || swapWith >= list.length) return;

    const ids = list.map((r) => r.id);
    [ids[idx], ids[swapWith]] = [ids[swapWith], ids[idx]];

    try {
      await api.put("/api/admin/dropoff-locations/reorder", { ids });
      message.success("Reordered");
      await reloadAll();
    } catch (e: any) {
      message.error(e?.response?.data?.error || "Reorder failed");
    }
  }

  const sortedRows = useMemo(
    () =>
      rows
        .slice()
        .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0)),
    [rows],
  );

  const locationColumns = useMemo(
    () =>
      [
        {
          title: "Location",
          key: "location",
          render: (_: any, r: DeliveryLocation) => (
            <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
              <div
                style={{
                  fontWeight: 700,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {r.name}
              </div>
              {r.description ? (
                <Text
                  type="secondary"
                  style={{
                    fontSize: 12,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    maxWidth: 300,
                  }}
                >
                  {r.description}
                </Text>
              ) : null}
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {r.isActive ? (
                  <Tag color="green">Active</Tag>
                ) : (
                  <Tag color="red">Inactive</Tag>
                )}
                {Number(r.minimumOrderValue || 0) > 0 ? (
                  <Tag color="gold">
                    ${Number(r.minimumOrderValue).toFixed(2)} minimum
                  </Tag>
                ) : (
                  <Tag>No minimum</Tag>
                )}
                {Number(r.minimumOrderValue || 0) > 0 &&
                r.minimumOrderAppliesToWholesale ? (
                  <Tag color="blue">Includes wholesale</Tag>
                ) : null}
              </div>
            </div>
          ),
        },
        ...(!isMobile
          ? ([
            {
              title: "Active",
              dataIndex: "isActive",
              width: 90,
              render: (v: boolean) =>
                v ? <Tag color="green">Yes</Tag> : <Tag color="red">No</Tag>,
            },
            {
              title: "Order",
              key: "order",
              width: 110,
              render: (_: any, r: DeliveryLocation) => (
                <Space size={6}>
                  <Button size="small" onClick={() => move(r.id, "up")}>
                    ↑
                  </Button>
                  <Button size="small" onClick={() => move(r.id, "down")}>
                    ↓
                  </Button>
                </Space>
              ),
            },
          ] as any[])
          : []),
        {
          title: "",
          key: "actions",
          width: isMobile ? 120 : 280,
          render: (_: any, r: DeliveryLocation) =>
            isMobile ? (
              <div style={{ display: "grid", gap: 6 }}>
                <Button size="small" block onClick={() => openEditLocation(r)}>
                  Edit
                </Button>
                <Button
                  size="small"
                  block
                  type="dashed"
                  onClick={() => setSchedulesModalLocation(r)}
                >
                  Schedules
                </Button>
                <Space size={4}>
                  <Button size="small" block onClick={() => move(r.id, "up")}>
                    ↑
                  </Button>
                  <Button size="small" block onClick={() => move(r.id, "down")}>
                    ↓
                  </Button>
                </Space>
                <Popconfirm
                  title="Delete this delivery location?"
                  description="This cannot be undone."
                  onConfirm={() => deleteLocation(r.id)}
                >
                  <Button danger size="small" block>
                    Delete
                  </Button>
                </Popconfirm>
              </div>
            ) : (
              <Space>
                <Button size="small" onClick={() => openEditLocation(r)}>
                  Edit
                </Button>
                <Button
                  size="small"
                  type="dashed"
                  onClick={() => setSchedulesModalLocation(r)}
                >
                  Schedules
                </Button>
                <Popconfirm
                  title="Delete this delivery location?"
                  description="This cannot be undone."
                  onConfirm={() => deleteLocation(r.id)}
                >
                  <Button danger size="small">
                    Delete
                  </Button>
                </Popconfirm>
              </Space>
            ),
        },
      ] as any[],
    [isMobile, rows],
  );

  return (
    <>
      <Card
        title="Delivery Locations"
        style={{ marginBottom: 20 }}
        extra={
          <Space>
            <Button onClick={reloadAll}>Refresh</Button>
            <Button type="primary" onClick={openCreate}>
              {isMobile ? "New" : "New Location"}
            </Button>
          </Space>
        }
        styles={{ body: { padding: isMobile ? 12 : undefined } }}
      >
        <Table
          rowKey="id"
          loading={loading}
          dataSource={sortedRows}
          columns={locationColumns}
          pagination={{
            pageSize: isMobile ? 8 : 50,
            showSizeChanger: !isMobile,
          }}
          size={isMobile ? "small" : "middle"}
          scroll={isMobile ? { x: 480 } : undefined}
          locale={{
            emptyText: (
              <Empty
                description="No delivery locations yet"
                image={Empty.PRESENTED_IMAGE_SIMPLE}
              />
            ),
          }}
        />
      </Card>

      {/* ── Per-location schedules section (desktop) ── */}
      {!isMobile && (
        <Card
          title="Cutoff & Delivery Schedules"
          styles={{ body: { padding: 0 } }}
        >
          {sortedRows.length === 0 ? (
            <div style={{ padding: 24 }}>
              <Empty
                description="Create delivery locations first"
                image={Empty.PRESENTED_IMAGE_SIMPLE}
              />
            </div>
          ) : (
            sortedRows.map((r, idx) => (
              <div
                key={r.id}
                style={{
                  padding: 16,
                  borderBottom:
                    idx < sortedRows.length - 1
                      ? "1px solid #f0f0f0"
                      : undefined,
                }}
              >
                <div style={{ marginBottom: 12 }}>
                  <Text strong style={{ fontSize: 14 }}>
                    {r.name}
                  </Text>
                  {!r.isActive && (
                    <Tag color="red" style={{ marginLeft: 8, fontSize: 11 }}>
                      Inactive
                    </Tag>
                  )}
                  {r.description && (
                    <Text
                      type="secondary"
                      style={{ display: "block", fontSize: 12 }}
                    >
                      {r.description}
                    </Text>
                  )}
                </div>
                <ScheduleList location={r} onChanged={reloadAll} canManage={canManage} />
              </div>
            ))
          )}
        </Card>
      )}

      {/* ── Create / Edit Location Modal ── */}
      <Modal
        open={locationModalOpen}
        title={
          editingLocation ? "Edit Delivery Location" : "New Delivery Location"
        }
        onCancel={() => setLocationModalOpen(false)}
        onOk={saveLocation}
        okText={editingLocation ? "Save" : "Create"}
        width={isMobile ? "100%" : 520}
        style={isMobile ? { top: 0, padding: 0 } : undefined}
        styles={isMobile ? { body: { padding: 12 } } : undefined}
        okButtonProps={{ size: isMobile ? "large" : "middle" }}
        cancelButtonProps={{ size: isMobile ? "large" : "middle" }}
      >
        <Form layout="vertical" form={locationForm}>
          <Form.Item
            name="name"
            label="Name"
            rules={[{ required: true, message: "Name is required" }]}
          >
            <Input
              placeholder="e.g. Borrowdale Farm Shop"
              size={isMobile ? "large" : "middle"}
            />
          </Form.Item>

          <Form.Item name="description" label="Description (optional)">
            <Input
              placeholder="Short hint customers will see (optional)"
              size={isMobile ? "large" : "middle"}
            />
          </Form.Item>

          <Form.Item
            name="minimumOrderValue"
            label="Minimum order value"
            extra="Set to 0 for no minimum order requirement."
            rules={[{ required: true, message: "Enter a minimum order value" }]}
          >
            <InputNumber
              min={0}
              precision={2}
              prefix="$"
              style={{ width: "100%" }}
              size={isMobile ? "large" : "middle"}
            />
          </Form.Item>

          <Form.Item
            name="minimumOrderAppliesToWholesale"
            label="Apply minimum to wholesale orders"
            valuePropName="checked"
            tooltip="When enabled, wholesale customers choosing this location must also meet its minimum order value."
          >
            <Switch />
          </Form.Item>

          <Form.Item name="requiresPersonalAddress" valuePropName="checked">
            <Checkbox>Require a personal address at retail checkout</Checkbox>
          </Form.Item>

          <Form.Item
            name="isActive"
            label="Active"
            valuePropName="checked"
            tooltip="Inactive locations won't show in checkout"
          >
            <Switch />
          </Form.Item>

          <Text type="secondary" style={{ fontSize: 12 }}>
            Tip: Once created, use the "Cutoff & Delivery Schedules" section to
            add schedules for this location.
          </Text>
        </Form>
      </Modal>

      {/* ── Mobile: Schedules Modal ── */}
      <Modal
        open={!!schedulesModalLocation}
        title={
          schedulesModalLocation
            ? `Schedules — ${schedulesModalLocation.name}`
            : "Schedules"
        }
        onCancel={() => setSchedulesModalLocation(null)}
        footer={null}
        width={isMobile ? "100%" : 600}
        style={isMobile ? { top: 0, padding: 0 } : undefined}
        styles={isMobile ? { body: { padding: 12 } } : undefined}
        destroyOnClose
      >
        {schedulesModalLocation && (
          <ScheduleList
            location={schedulesModalLocation}
            onChanged={reloadAll}
            canManage={canManage}
          />
        )}
      </Modal>
    </>
  );
}
