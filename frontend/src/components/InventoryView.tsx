import React, { useMemo, useState } from 'react';
import { PackagePlus, Plus, Search } from 'lucide-react';
import { DealerDatabase, RepairCategoryId, StockMovementType, UserRole } from '../types/dealer';
import { formatCurrency, formatDateTimeLocal } from '../services/dealerStore';
import { Modal } from './ui/Modal';

interface InventoryViewProps {
  db: DealerDatabase;
  role: UserRole;
  stockModalOpen: boolean;
  onSetStockModalOpen: (open: boolean) => void;
  onCreatePart: (input: {
    partNumber: string;
    name: string;
    category: RepairCategoryId | 'general_service';
    compatibleModelIds: string[];
    quantityAvailable: number;
    reorderThreshold: number;
    unitPrice: number;
    actorRole: string;
  }) => { ok: boolean; error?: string };
  onAdjustStock: (input: {
    partId: string;
    movementType: Exclude<StockMovementType, 'SERVICE_DEDUCTION'>;
    quantityDelta: number;
    reason: string;
    actorRole: string;
  }) => { ok: boolean; error?: string };
}

export function InventoryView({
  db,
  role,
  stockModalOpen,
  onSetStockModalOpen,
  onCreatePart,
  onAdjustStock,
}: InventoryViewProps) {
  const [tab, setTab] = useState<'CATALOGUE' | 'MOVEMENTS'>('CATALOGUE');
  const [search, setSearch] = useState('');
  const [modelFilter, setModelFilter] = useState('ALL');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  // Add Part modal state
  const [addPartOpen, setAddPartOpen] = useState(false);
  const [partNumber, setPartNumber] = useState('');
  const [partName, setPartName] = useState('');
  const [partCategory, setPartCategory] = useState<RepairCategoryId | 'general_service'>('general_service');
  const [compatIds, setCompatIds] = useState<string[]>(db.vehicleModels.map((m) => m.id));
  const [initialQty, setInitialQty] = useState(0);
  const [reorderThreshold, setReorderThreshold] = useState(5);
  const [unitPrice, setUnitPrice] = useState(0);
  const [addPartError, setAddPartError] = useState<string | null>(null);

  // Stock adjustment form
  const [selectedPartId, setSelectedPartId] = useState(db.parts[0]?.id ?? '');
  const [movementType, setMovementType] = useState<'RECEIPT' | 'ADJUSTMENT'>('RECEIPT');
  const [qtyDelta, setQtyDelta] = useState(5);
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const effectivePartId = db.parts.some((p) => p.id === selectedPartId)
    ? selectedPartId
    : db.parts[0]?.id ?? '';

  const filteredParts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.parts.filter((p) => {
      if (modelFilter !== 'ALL' && !p.compatibleModelIds.includes(modelFilter)) return false;
      if (lowStockOnly && p.quantityAvailable > p.reorderThreshold) return false;
      if (!q) return true;
      return (
        p.partNumber.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [db.parts, search, modelFilter, lowStockOnly]);

  const lowStockCount = db.parts.filter((p) => p.quantityAvailable <= p.reorderThreshold).length;

  const handleOpenAdjustForPart = (partId: string) => {
    setSelectedPartId(partId);
    setMovementType('RECEIPT');
    setQtyDelta(5);
    setReason('');
    setFormError(null);
    onSetStockModalOpen(true);
  };

  const handleAddPartSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAddPartError(null);
    const res = onCreatePart({
      partNumber,
      name: partName,
      category: partCategory,
      compatibleModelIds: compatIds,
      quantityAvailable: initialQty,
      reorderThreshold,
      unitPrice,
      actorRole: role === 'INVENTORY_MANAGER' ? 'Inventory Manager' : 'Service Staff',
    });
    if (!res.ok) {
      setAddPartError(res.error ?? 'Failed to add part.');
      return;
    }
    setPartNumber('');
    setPartName('');
    setInitialQty(0);
    setUnitPrice(0);
    setAddPartOpen(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!effectivePartId) {
      setFormError('Add a part to the catalogue before adjusting stock.');
      return;
    }
    const res = onAdjustStock({
      partId: effectivePartId,
      movementType,
      quantityDelta: qtyDelta,
      reason,
      actorRole: role === 'INVENTORY_MANAGER' ? 'Inventory Manager' : 'Service Staff',
    });
    if (!res.ok) {
      setFormError(res.error ?? 'Failed to update stock.');
      return;
    }
    setReason('');
    onSetStockModalOpen(false);
  };

  const toggleCompat = (modelId: string) => {
    setCompatIds((prev) =>
      prev.includes(modelId) ? prev.filter((id) => id !== modelId) : [...prev, modelId],
    );
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <p className="text-[13.5px] font-medium text-slate-500">Catalogue Parts</p>
          <p className="mt-1.5 font-display text-[28px] font-semibold tabular-nums leading-tight text-[#1b2430]">{db.parts.length}</p>
          <p className="mt-1 text-[13.5px] text-slate-500">Mapped across 5 Ford models</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <p className="text-[13.5px] font-medium text-slate-500">Low-Stock Alerts</p>
          <p className={`mt-1.5 font-display text-[28px] font-semibold tabular-nums leading-tight ${lowStockCount > 0 ? 'text-amber-700' : 'text-[#1b2430]'}`}>
            {lowStockCount}
          </p>
          <p className="mt-1 text-[13.5px] text-slate-500">At or below reorder threshold</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <p className="text-[13.5px] font-medium text-slate-500">Logged Movements</p>
          <p className="mt-1.5 font-display text-[28px] font-semibold tabular-nums leading-tight text-[#1b2430]">{db.stockMovements.length}</p>
          <p className="mt-1 text-[13.5px] text-slate-500">Receipts, audits & service deductions</p>
        </div>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('CATALOGUE')}
              className={`px-3 py-1.5 text-[13.5px] font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'CATALOGUE' ? 'bg-white text-[#1b2430] shadow-sm' : 'text-slate-600 hover:text-[#1b2430]'
              }`}
            >
              Parts Catalogue
            </button>
            <button
              type="button"
              onClick={() => setTab('MOVEMENTS')}
              className={`px-3 py-1.5 text-[13.5px] font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'MOVEMENTS' ? 'bg-white text-[#1b2430] shadow-sm' : 'text-slate-600 hover:text-[#1b2430]'
              }`}
            >
              Stock Movement History
            </button>
          </div>

          {tab === 'CATALOGUE' && (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:flex-none min-w-[180px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search part # or name..."
                  className="w-full pl-9 pr-3 py-2 text-[13.5px] bg-slate-50 border border-slate-200 rounded-lg focus:bg-white"
                />
              </div>
              <select
                value={modelFilter}
                onChange={(e) => setModelFilter(e.target.value)}
                className="px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg text-slate-700"
              >
                <option value="ALL">All Ford Models</option>
                {db.vehicleModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setLowStockOnly((v) => !v)}
                className={`px-3 py-2 text-[13.5px] font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  lowStockOnly
                    ? 'bg-amber-50 border-amber-300 text-amber-800'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Low Stock Only ({lowStockCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddPartError(null);
                  setAddPartOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-[13.5px] font-medium text-[#0077a8] bg-[#e6f6fc] hover:bg-[#d2eef9] rounded-md transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Part
              </button>
            </div>
          )}
        </div>

        {tab === 'CATALOGUE' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-[13.5px] text-slate-500 border-b border-slate-200 bg-slate-50/70">
                <tr>
                  <th className="py-2.5 px-4 sm:px-6 font-medium">Part #</th>
                  <th className="py-2.5 px-4 font-medium">Name & Compatibility</th>
                  <th className="py-2.5 px-4 font-medium text-right">Unit Price</th>
                  <th className="py-2.5 px-4 font-medium text-right">On Hand</th>
                  <th className="py-2.5 px-4 font-medium text-right">Threshold</th>
                  <th className="py-2.5 px-4 font-medium">State</th>
                  <th className="py-2.5 px-4 sm:px-6 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredParts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 px-6 text-center text-sm text-slate-500">
                      {db.parts.length === 0 ? (
                        <div className="space-y-2.5">
                          <p>No parts added to the catalogue yet.</p>
                          <button
                            type="button"
                            onClick={() => setAddPartOpen(true)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-md hover:bg-[#006891] transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add First Part
                          </button>
                        </div>
                      ) : (
                        'No parts match your filters.'
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredParts.map((part) => {
                    const compatLabels = part.compatibleModelIds
                      .map((id) => db.vehicleModels.find((m) => m.id === id)?.name.replace('Ford ', '') ?? id)
                      .join(', ');
                    const state =
                      part.quantityAvailable === 0
                        ? { label: 'Out of Stock', cls: 'text-red-700 font-medium' }
                        : part.quantityAvailable <= part.reorderThreshold
                          ? { label: 'Low Stock', cls: 'text-amber-700 font-medium' }
                          : { label: 'Available', cls: 'text-emerald-700 font-medium' };

                    return (
                      <tr key={part.id} className="hover:bg-slate-50/60">
                        <td className="py-3 px-4 sm:px-6 font-mono text-[13.5px] font-medium text-[#1b2430] whitespace-nowrap">
                          {part.partNumber}
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-[13.5px] font-medium text-[#1b2430]">{part.name}</div>
                          <div className="text-[12.5px] text-slate-500 mt-0.5">
                            Fits: {compatLabels || 'No models mapped'}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[13.5px] text-right text-slate-700 whitespace-nowrap">
                          {formatCurrency(part.unitPrice)}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[13.5px] text-right font-semibold text-[#1b2430]">
                          {part.quantityAvailable}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[13.5px] text-right text-slate-500">
                          {part.reorderThreshold}
                        </td>
                        <td className="py-3 px-4 text-[13.5px] whitespace-nowrap">
                          <span className={state.cls}>{state.label}</span>
                        </td>
                        <td className="py-3 px-4 sm:px-6 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleOpenAdjustForPart(part.id)}
                            className="text-[13.5px] font-medium text-[#0077a8] hover:underline"
                          >
                            Adjust Stock
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-[13.5px] text-slate-500 border-b border-slate-200 bg-slate-50/70">
                <tr>
                  <th className="py-2.5 px-4 sm:px-6 font-medium">Timestamp</th>
                  <th className="py-2.5 px-4 font-medium">Part</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium">Reason</th>
                  <th className="py-2.5 px-4 font-medium text-right">Delta</th>
                  <th className="py-2.5 px-4 sm:px-6 font-medium text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {db.stockMovements.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 px-6 text-center text-sm text-slate-500">
                      No stock movements recorded yet.
                    </td>
                  </tr>
                ) : (
                  db.stockMovements.map((sm) => {
                    const pt = db.parts.find((p) => p.id === sm.partId);
                    return (
                      <tr key={sm.id} className="hover:bg-slate-50/60">
                        <td className="py-3 px-4 sm:px-6 font-mono text-[13.5px] text-slate-500 whitespace-nowrap">
                          {formatDateTimeLocal(sm.createdAt)}
                        </td>
                        <td className="py-3 px-4 text-[13.5px]">
                          <span className="font-mono font-medium text-[#1b2430]">{pt?.partNumber ?? sm.partId}</span>
                          <span className="text-slate-500 ml-1.5">{pt?.name}</span>
                        </td>
                        <td className="py-3 px-4 text-[13.5px] text-slate-600 whitespace-nowrap">
                          {sm.movementType === 'SERVICE_DEDUCTION'
                            ? 'Service Deduction'
                            : sm.movementType === 'RECEIPT'
                              ? 'Receipt'
                              : 'Adjustment'}
                        </td>
                        <td className="py-3 px-4 text-[13.5px] text-slate-600">
                          {sm.reason} · <span className="text-slate-400">{sm.actorRole}</span>
                        </td>
                        <td className={`py-3 px-4 font-mono tabular-nums text-[13.5px] text-right font-semibold whitespace-nowrap ${sm.quantityDelta >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                          {sm.quantityDelta >= 0 ? `+${sm.quantityDelta}` : sm.quantityDelta}
                        </td>
                        <td className="py-3 px-4 sm:px-6 font-mono tabular-nums text-[13.5px] text-right text-[#1b2430] whitespace-nowrap">
                          {sm.balanceAfter}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add Part Modal */}
      <Modal
        open={addPartOpen}
        onClose={() => {
          setAddPartError(null);
          setAddPartOpen(false);
        }}
        title="Add Part to Catalogue"
        subtitle="Define part metadata, supported Ford models, reorder threshold, and opening stock."
      >
        <form onSubmit={handleAddPartSubmit} className="space-y-4">
          {addPartError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-[13.5px] text-red-800">{addPartError}</div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-slate-700">Part Number</span>
              <input
                type="text"
                value={partNumber}
                onChange={(e) => setPartNumber(e.target.value)}
                placeholder="e.g., PART-1001"
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg font-mono uppercase"
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-slate-700">Category</span>
              <select
                value={partCategory}
                onChange={(e) => setPartCategory(e.target.value as RepairCategoryId | 'general_service')}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
              >
                <option value="general_service">General Service</option>
                {db.repairCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-slate-700">Part Name</span>
            <input
              type="text"
              value={partName}
              onChange={(e) => setPartName(e.target.value)}
              placeholder="e.g., Oil Filter"
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
              required
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-slate-700">Opening Stock</span>
              <input
                type="number"
                min={0}
                value={initialQty}
                onChange={(e) => setInitialQty(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-slate-700">Reorder At</span>
              <input
                type="number"
                min={0}
                value={reorderThreshold}
                onChange={(e) => setReorderThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-slate-700">Unit Price ($)</span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={unitPrice}
                onChange={(e) => setUnitPrice(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg font-mono"
              />
            </label>
          </div>
          <div className="space-y-1.5">
            <span className="text-[13.5px] font-medium text-slate-700 block">Compatible Ford Models</span>
            <div className="flex flex-wrap gap-2">
              {db.vehicleModels.map((m) => (
                <label
                  key={m.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[13.5px] bg-slate-50 border border-slate-200 rounded-md cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={compatIds.includes(m.id)}
                    onChange={() => toggleCompat(m.id)}
                    className="rounded border-slate-300 text-[#007fb2]"
                  />
                  <span>{m.name.replace('Ford ', '')}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setAddPartOpen(false)}
              className="px-4 py-2 text-[13.5px] font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-md hover:bg-[#006891]"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Part
            </button>
          </div>
        </form>
      </Modal>

      {/* Stock Receipt / Adjustment Modal */}
      <Modal
        open={stockModalOpen}
        onClose={() => {
          setFormError(null);
          onSetStockModalOpen(false);
        }}
        title="Receive or Adjust Stock"
        subtitle="Every stock change creates an auditable movement entry."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-[13.5px] text-red-800">{formError}</div>
          )}
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-slate-700">Part</span>
            <select
              value={effectivePartId}
              onChange={(e) => setSelectedPartId(e.target.value)}
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
            >
              {db.parts.length === 0 ? (
                <option value="">No parts in catalogue yet</option>
              ) : (
                db.parts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.partNumber} · {p.name} (On hand: {p.quantityAvailable})
                  </option>
                ))
              )}
            </select>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-slate-700">Movement Type</span>
              <select
                value={movementType}
                onChange={(e) => setMovementType(e.target.value as 'RECEIPT' | 'ADJUSTMENT')}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
              >
                <option value="RECEIPT">Stock Receipt (+)</option>
                <option value="ADJUSTMENT">Manual Adjustment (+/-)</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-slate-700">Quantity Change</span>
              <input
                type="number"
                value={qtyDelta}
                onChange={(e) => setQtyDelta(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg font-mono"
                required
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-slate-700">Reason / Purchase Order</span>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., PO replenishment shipment"
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
              required
            />
          </label>
          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => onSetStockModalOpen(false)}
              className="px-4 py-2 text-[13.5px] font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!effectivePartId}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891] disabled:opacity-50"
            >
              <PackagePlus className="w-3.5 h-3.5" />
              Save Stock Update
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
