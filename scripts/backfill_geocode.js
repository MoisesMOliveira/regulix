import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function geocodeAddressString(query) {
  if (!query) return null;
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1`;
    const resp = await fetch(url, { headers: { 'User-Agent': 'regulix-app/1.0 (your-email@example.com)' } });
    const arr = await resp.json();
    if (Array.isArray(arr) && arr.length > 0) {
      const first = arr[0];
      return { latitude: parseFloat(first.lat), longitude: parseFloat(first.lon) };
    }
  } catch (err) {
    console.warn('Geocode error for', query, err && err.message);
  }
  return null;
}

function buildAddressStringFromProfile(p) {
  if (!p) return '';
  const addr = p.endereco || p.address || {};
  const parts = [];
  if (addr.rua) parts.push(addr.rua);
  if (addr.street) parts.push(addr.street);
  if (addr.numero) parts.push(addr.numero);
  if (addr.number) parts.push(addr.number);
  if (addr.bairro) parts.push(addr.bairro);
  if (addr.neighborhood) parts.push(addr.neighborhood);
  if (addr.cidade) parts.push(addr.cidade);
  if (addr.city) parts.push(addr.city);
  if (p.city) parts.push(p.city);
  if (addr.cep) parts.push(addr.cep);
  if (addr.postcode) parts.push(addr.postcode);
  return parts.filter(Boolean).join(', ');
}

async function backfill(batchSize = 50) {
  console.log('Starting backfill of lat/lon for users...');
  const { data: users, error } = await supabase
    .from('user')
    .select('id, profile, city')
    .ilike('role', 'profissional')
    .is('latitude', null)
    .is('longitude', null)
    .limit(batchSize);

  if (error) {
    console.error('Error fetching users for backfill:', error);
    return;
  }

  for (const u of users) {
    let profile = u.profile;
    if (typeof profile === 'string') {
      try { profile = JSON.parse(profile); } catch (e) { profile = {}; }
    }
    profile = profile || {};
    if (u.city && !profile.city) profile.city = u.city;
    const addrStr = buildAddressStringFromProfile(profile);
    if (!addrStr) {
      console.log('Skipping user (no address):', u.id);
      continue;
    }
    console.log('Geocoding for user', u.id, addrStr);
    const coords = await geocodeAddressString(addrStr);
    if (coords) {
      const { data, error } = await supabase.from('user').update({ latitude: coords.latitude, longitude: coords.longitude }).eq('id', u.id);
      if (error) console.error('Error updating user coords', u.id, error);
      else console.log('Updated', u.id, coords);
    } else {
      console.log('No coords found for', u.id);
    }
    await sleep(1100); // Nominatim rate limit politeness
  }
  console.log('Backfill batch completed. Run again to process next batch.');
}

if (require.main === module) {
  const size = parseInt(process.argv[2]) || 50;
  backfill(size).catch(err => console.error(err));
}
