export async function api(path, data, token, signal) {
  const headers = {};
  const session = localStorage.getItem('commoncart-session');
  if (session) headers['X-CommonCart-Session'] = session;
  if (data) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(path, { method: data ? 'POST' : 'GET', headers, body: data ? JSON.stringify(data) : undefined, signal });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The request failed.');
  return result;
}
