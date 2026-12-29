import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '../api/client';
import { downloadExportFile } from '../utils/download';
import { ReportSectionHeader } from './ReportSectionHeader';

const AGE_BRACKETS = ['13-17', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'] as const;

interface AudienceRow {
  segmentKey: string;
  percentage: number | null;
  highlightNote?: string | null;
  sourceSystem?: string;
}

interface AudienceManualEditorProps {
  monthKey: string;
  monthLabel: string;
  isLocked?: boolean;
  audience: {
    gender: AudienceRow[];
    country: AudienceRow[];
    language: AudienceRow[];
    age: AudienceRow[];
    activeHours: AudienceRow[];
  };
  onSaved: () => Promise<void> | void;
}

export const AudienceManualEditor: React.FC<AudienceManualEditorProps> = ({
  monthKey,
  monthLabel,
  isLocked = false,
  audience,
  onSaved
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [womenPct, setWomenPct] = useState('');
  const [menPct, setMenPct] = useState('');
  const [countryName, setCountryName] = useState('');
  const [countryPct, setCountryPct] = useState('');
  const [langName, setLangName] = useState('');
  const [langPct, setLangPct] = useState('');
  const [daysLabel, setDaysLabel] = useState('');
  const [timeSlotLabel, setTimeSlotLabel] = useState('');
  const [ageInputs, setAgeInputs] = useState<Record<string, string>>({});

  const openEditor = () => {
    if (isOpen) {
      setIsOpen(false);
      return;
    }
    const w = audience.gender.find((g) => g.segmentKey.toLowerCase().includes('mujer'));
    const m = audience.gender.find((g) => g.segmentKey.toLowerCase().includes('hombre'));
    const c = audience.country[0];
    const l = audience.language[0];
    const h = audience.activeHours[0];

    // Solo prellenar campos manuales o idioma/horarios; los de Meta API se muestran como referencia para evitar sobrescribirlos accidentalmente
    setWomenPct(w?.sourceSystem === 'manual' && w.percentage !== null ? String(w.percentage) : '');
    setMenPct(m?.sourceSystem === 'manual' && m.percentage !== null ? String(m.percentage) : '');
    setCountryName(c?.sourceSystem === 'manual' ? c.segmentKey : '');
    setCountryPct(c?.sourceSystem === 'manual' && c.percentage !== null ? String(c.percentage) : '');
    setLangName(l?.segmentKey ?? 'Español');
    setLangPct(l?.percentage !== null && l?.percentage !== undefined ? String(l.percentage) : '');
    setDaysLabel(h?.segmentKey ?? '');
    setTimeSlotLabel(h?.highlightNote ?? '');

    const nextAges: Record<string, string> = {};
    for (const bracket of AGE_BRACKETS) {
      const found = audience.age.find((a) => a.segmentKey === bracket);
      nextAges[bracket] =
        found?.sourceSystem === 'manual' && found.percentage !== null ? String(found.percentage) : '';
    }
    setAgeInputs(nextAges);
    setFeedback(null);
    setIsOpen(true);
  };

  const toOptNum = (val: string): number | null => {
    const clean = val.trim().replace(',', '.');
    if (!clean) return null;
    const parsed = Number(clean);
    return Number.isNaN(parsed) ? null : parsed;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = { monthKey };

      const wNum = toOptNum(womenPct);
      const mNum = toOptNum(menPct);
      if (wNum !== null || mNum !== null) {
        payload.gender = {
          ...(wNum !== null ? { womenPct: wNum } : {}),
          ...(mNum !== null ? { menPct: mNum } : {})
        };
      }

      const cNum = toOptNum(countryPct);
      if (countryName.trim() && cNum !== null) {
        payload.country = { name: countryName.trim(), percentage: cNum };
      }

      const lNum = toOptNum(langPct);
      if (langName.trim() && lNum !== null) {
        payload.language = { name: langName.trim(), percentage: lNum };
      }

      if (daysLabel.trim()) {
        payload.activeHours = {
          daysLabel: daysLabel.trim(),
          timeSlotLabel: timeSlotLabel.trim()
        };
      }

      const ageDist: Record<string, number> = {};
      for (const bracket of AGE_BRACKETS) {
        const val = toOptNum(ageInputs[bracket] || '');
        if (val !== null) ageDist[bracket] = val;
      }
      if (Object.keys(ageDist).length > 0) {
        payload.ageDistribution = ageDist;
      }

      const res = await api.saveAudienceManual(payload);
      await onSaved();
      setIsOpen(false);
      if (res.updated === 0) {
        setFeedback('No se enviaron valores nuevos para guardar.');
      }
    } catch (err) {
      setFeedback((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const placeholderFor = (row?: AudienceRow) =>
    row?.percentage !== null && row?.percentage !== undefined ? `${row.percentage}% actual` : 'S/D';

  const wCurr = audience.gender.find((g) => g.segmentKey.toLowerCase().includes('mujer'));
  const mCurr = audience.gender.find((g) => g.segmentKey.toLowerCase().includes('hombre'));
  const cCurr = audience.country[0];

  return (
    <>
      <ReportSectionHeader
        eyebrow="FIDEOS SUMESA / INSTAGRAM · AUDIENCIA"
        title="Perfil de comunidad y horarios de actividad"
        subtitle="Perfil de seguidores del panel profesional; orienta la planificación, no demuestra hábitos de compra."
        rightSlot={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                void downloadExportFile(
                  api.exportCsvUrl('audience', monthKey),
                  `sumesa_audiencia_ig_${monthKey}.csv`
                )
              }
              className="inline-flex items-center gap-1.5 rounded border border-[#123D80]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#123D80] hover:bg-[#EFF4FA]"
            >
              <Download className="h-3.5 w-3.5" /> CSV Audiencia
            </button>
            <button
              type="button"
              disabled={isLocked}
              title={isLocked ? 'Mes cerrado: reabre para editar' : undefined}
              onClick={openEditor}
              className="rounded border border-[#123D80] px-3 py-1.5 text-xs font-semibold text-[#123D80] hover:bg-[#EFF4FA] disabled:opacity-50"
            >
              {isLocked ? 'Audiencia bloqueada (mes cerrado)' : isOpen ? 'Cerrar editor' : 'Completar / editar audiencia manual'}
            </button>
          </div>
        }
      />

      {feedback && (
        <div className="mb-4 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {feedback}
        </div>
      )}

      {isOpen && (
        <form onSubmit={handleSubmit} className="mb-6 rounded border border-[#123D80]/30 bg-[#EFF4FA] p-4 space-y-4">
          <div>
            <div className="text-sm font-bold text-[#092D63]">
              Completar / editar audiencia de Instagram ({monthLabel})
            </div>
            <p className="mt-0.5 text-xs text-[#53677E]">
              Meta API no entrega idioma ni horarios activos, y tampoco demografía histórica de meses anteriores. Deja un campo vacío si deseas conservar el dato actual de la API o mantener S/D.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-xs font-semibold text-[#123D80]">
              Idioma principal
              <input
                type="text"
                value={langName}
                onChange={(e) => setLangName(e.target.value)}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                placeholder="Español"
              />
            </label>
            <label className="block text-xs font-semibold text-[#123D80]">
              % Idioma
              <input
                type="text"
                value={langPct}
                onChange={(e) => setLangPct(e.target.value)}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                placeholder="ej. 96,4"
              />
            </label>
            <label className="block text-xs font-semibold text-[#123D80]">
              Días mayor actividad
              <input
                type="text"
                value={daysLabel}
                onChange={(e) => setDaysLabel(e.target.value)}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                placeholder="ej. Lun / Jue / Dom"
              />
            </label>
            <label className="block text-xs font-semibold text-[#123D80]">
              Franja horaria
              <input
                type="text"
                value={timeSlotLabel}
                onChange={(e) => setTimeSlotLabel(e.target.value)}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                placeholder="ej. 18:00 y 21:00 h"
              />
            </label>
          </div>

          <div className="border-t border-[#123D80]/15 pt-3">
            <div className="mb-2 text-xs font-bold uppercase tracking-wide text-[#123D80]">
              Género y país (opcional: útil para meses pasados desde capturas del celular)
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="block text-xs font-semibold text-[#123D80]">
                % Mujeres
                <input
                  type="text"
                  value={womenPct}
                  onChange={(e) => setWomenPct(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                  placeholder={placeholderFor(wCurr)}
                />
              </label>
              <label className="block text-xs font-semibold text-[#123D80]">
                % Hombres
                <input
                  type="text"
                  value={menPct}
                  onChange={(e) => setMenPct(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                  placeholder={placeholderFor(mCurr)}
                />
              </label>
              <label className="block text-xs font-semibold text-[#123D80]">
                País principal
                <input
                  type="text"
                  value={countryName}
                  onChange={(e) => setCountryName(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                  placeholder={cCurr ? cCurr.segmentKey : 'Ecuador'}
                />
              </label>
              <label className="block text-xs font-semibold text-[#123D80]">
                % País principal
                <input
                  type="text"
                  value={countryPct}
                  onChange={(e) => setCountryPct(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                  placeholder={placeholderFor(cCurr)}
                />
              </label>
            </div>
          </div>

          <div className="border-t border-[#123D80]/15 pt-3">
            <div className="mb-2 text-xs font-bold uppercase tracking-wide text-[#123D80]">
              Distribución por edades % (opcional)
            </div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-7">
              {AGE_BRACKETS.map((bracket) => {
                const found = audience.age.find((a) => a.segmentKey === bracket);
                return (
                  <label key={bracket} className="block text-xs font-semibold text-[#123D80]">
                    {bracket}
                    <input
                      type="text"
                      value={ageInputs[bracket] ?? ''}
                      onChange={(e) => setAgeInputs({ ...ageInputs, [bracket]: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900"
                      placeholder={placeholderFor(found)}
                    />
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded bg-[#092D63] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#123D80] disabled:opacity-60"
            >
              {saving ? 'Guardando...' : 'Guardar audiencia'}
            </button>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="rounded border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </>
  );
};
