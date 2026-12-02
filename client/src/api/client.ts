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
  getInstagram: (month: string) => request<any>(`/api/dashboard/instagram?month=${encodeURIComponent(month)}`),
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

  uploadCsv: (formData: FormData) => request<any>('/api/import/csv', { method: 'POST', body: formData }),
  uploadCronopost: (formData: FormData) => request<any>('/api/import/cronopost', { method: 'POST', body: formData })
};
