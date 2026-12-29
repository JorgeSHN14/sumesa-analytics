const API_BASE = '';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Error HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  getOverview: (month: string) => request<any>(`/api/dashboard/overview?month=${encodeURIComponent(month)}`),
  getInstagram: (month: string, audienceDate?: string) =>
    request<any>(
      `/api/dashboard/instagram?month=${encodeURIComponent(month)}${
        audienceDate ? `&audienceDate=${encodeURIComponent(audienceDate)}` : ''
      }`
    ),
  getFacebook: (month: string) => request<any>(`/api/dashboard/facebook?month=${encodeURIComponent(month)}`),
  getContent: (month: string) => request<any>(`/api/dashboard/content?month=${encodeURIComponent(month)}`),
  getGrid: (month: string, year: string) =>
    request<any>(`/api/dashboard/grid?month=${encodeURIComponent(month)}&year=${encodeURIComponent(year)}`),
  getCoverage: (year: string) => request<any>(`/api/dashboard/coverage?year=${encodeURIComponent(year)}`),

  saveGoal: (body: Record<string, unknown>) =>
    request<any>('/api/editorial/goals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }),
  updateContentMeta: (id: string, body: Record<string, unknown>) =>
    request<any>(`/api/editorial/content/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }),
  linkCronopost: (id: string, contentItemId: string | null) =>
    request<any>(`/api/editorial/cronopost/${id}/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contentItemId })
    }),
  createCronopost: (body: Record<string, unknown>) =>
    request<any>('/api/editorial/cronopost', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }),
  updateCronopost: (id: string, body: Record<string, unknown>) =>
    request<any>(`/api/editorial/cronopost/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }),
  deleteCronopost: (id: string) =>
    request<any>(`/api/editorial/cronopost/${id}`, { method: 'DELETE' }),
  cleanupPdfReference: () =>
    request<any>('/api/sync/cleanup-pdf-reference', { method: 'POST' }),
  addAdInvestment: (body: Record<string, unknown>) =>
    request<any>('/api/editorial/ad-investments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }),
  deleteAdInvestment: (id: string) =>
    request<any>(`/api/editorial/ad-investments/${id}`, { method: 'DELETE' }),
  savePanelManual: (body: Record<string, unknown>) =>
    request<any>('/api/editorial/panel-manual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }),
  saveAudienceManual: (body: Record<string, unknown>) =>
    request<any>('/api/editorial/audience-manual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }),

  getMetaStatus: () => request<any>('/api/sync/meta/status'),
  saveMetaConfig: (body: Record<string, unknown>) =>
    request<any>('/api/sync/meta/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }),
  testMetaConnection: () => request<any>('/api/sync/meta/test', { method: 'POST' }),
  extractFromMeta: (body: Record<string, unknown>) =>
    request<any>('/api/sync/meta/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }),

  getSchedulerStatus: () => request<any>('/api/sync/scheduler/status'),
  getSyncRuns: (status = 'all', limit = 30) =>
    request<any>(`/api/sync/runs?status=${encodeURIComponent(status)}&limit=${limit}`),
  getRunLogs: (runId: string) => request<any>(`/api/sync/runs/${encodeURIComponent(runId)}/logs`),
  getRecentLogs: (level = 'all', limit = 120) =>
    request<any>(`/api/sync/logs/recent?level=${encodeURIComponent(level)}&limit=${limit}`),
  getConflicts: (status = 'all') =>
    request<any>(`/api/sync/conflicts?status=${encodeURIComponent(status)}`),
  resolveConflict: (id: string, decision: 'kept_existing' | 'accepted_incoming', note?: string) =>
    request<any>(`/api/sync/conflicts/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, note })
    }),

  uploadCsv: (formData: FormData) => request<any>('/api/import/csv', { method: 'POST', body: formData }),
  uploadCronopost: (formData: FormData) => request<any>('/api/import/cronopost', { method: 'POST', body: formData }),

  getClosureDetail: (monthKey: string) =>
    request<any>(`/api/editorial/closures/${encodeURIComponent(monthKey)}`),
  setMonthLock: (monthKey: string, isLocked: boolean, notes?: string) =>
    request<any>(`/api/editorial/closures/${encodeURIComponent(monthKey)}/lock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isLocked, notes })
    }),

  exportExcelUrl: (monthKey: string, year?: string) =>
    `/api/export/excel?month=${encodeURIComponent(monthKey)}${year ? `&year=${encodeURIComponent(year)}` : ''}`,
  exportCsvUrl: (
    dataset: 'monthly_summary' | 'ig_daily' | 'fb_daily' | 'content' | 'cronopost' | 'audience' | 'annual_grid',
    monthKey: string,
    year?: string
  ) =>
    `/api/export/csv?dataset=${encodeURIComponent(dataset)}&month=${encodeURIComponent(monthKey)}${
      year ? `&year=${encodeURIComponent(year)}` : ''
    }`
};
