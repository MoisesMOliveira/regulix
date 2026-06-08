import { serve } from "https://deno.land/std/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL"),
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
);

function validarCEP(cep) {
  return /^[0-9]{8}$/.test(cep);
}

async function fetchViaCEP(cep) {
  const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
  const data = await res.json();

  if (data.erro) return null;

  return {
    cep: data.cep.replace("-", ""),
    logradouro: data.logradouro,
    bairro: data.bairro,
    cidade: data.localidade,
    uf: data.uf,
    ibge: data.ibge,
    origem: "viacep"
  };
}

async function fetchBrasilAPI(cep) {
  try {
    const res = await fetch(`https://brasilapi.com.br/api/cep/v1/${cep}`);
    const data = await res.json();

    return {
      cep: data.cep.replace("-", ""),
      logradouro: data.street,
      bairro: data.neighborhood,
      cidade: data.city,
      uf: data.state,
      ibge: data.city_ibge,
      origem: "brasilapi"
    };
  } catch {
    return null;
  }
}

serve(async (req) => {
  const { cep } = await req.json();

  if (!validarCEP(cep)) {
    return new Response("CEP inválido", { status: 400 });
  }

  // 1. CACHE
  const { data: cache } = await supabase
    .from("ceps")
    .select("*")
    .eq("cep", cep)
    .maybeSingle();

  if (cache) {
    return new Response(JSON.stringify({ source: "cache", data: cache }), {
      status: 200
    });
  }

  // 2. API principal
  let result = await fetchViaCEP(cep);

  // 3. fallback
  if (!result) {
    result = await fetchBrasilAPI(cep);
  }

  if (!result) {
    return new Response("CEP não encontrado", { status: 404 });
  }

  // 4. salvar
  await supabase.rpc("upsert_cep", {
    p_cep: result.cep,
    p_logradouro: result.logradouro,
    p_bairro: result.bairro,
    p_cidade: result.cidade,
    p_uf: result.uf,
    p_ibge: result.ibge,
    p_origem: result.origem
  });

  return new Response(JSON.stringify({ source: "api", data: result }), {
    status: 200
  });
});