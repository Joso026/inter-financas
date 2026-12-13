// Cliente mínimo e SOMENTE LEITURA da API Pluggy (https://docs.pluggy.ai).
// Só usa GET (e o POST /auth para obter a chave). Nenhuma operação de pagamento existe aqui.

const BASE = process.env.PLUGGY_BASE_URL || "https://api.pluggy.ai"; // trocar só para testes locais
const VALIDADE_CHAVE_MS = 110 * 60 * 1000; // a chave vale 2h; renovamos com folga

export interface Conta {
  id: string;
  itemId: string;
  type: "BANK" | "CREDIT";
  subtype: string;
  name: string;
  marketingName?: string | null;
  number: string;
  balance: number;
  currencyCode: string;
  creditData?: { availableCreditLimit?: number; creditLimit?: number } | null;
}

export interface Transacao {
  id: string;
  accountId: string;
  description: string;
  amount: number;
  currencyCode: string;
  date: string;
  type: "DEBIT" | "CREDIT";
  status?: string;
  category?: string | null;
  categoryId?: string | null;
  balance?: number | null;
  createdAt?: string;
  creditCardMetadata?: {
    installmentNumber?: number | null;
    totalInstallments?: number | null;
    totalAmount?: number | null;
    purchaseDate?: string | null;
    billId?: string | null;
  } | null;
}

export interface Item {
  id: string;
  status: string;
  executionStatus?: string;
  lastUpdatedAt?: string | null;
  connector?: { name?: string };
}

export class PluggyClient {
  private chave: string | null = null;
  private chaveObtidaEm = 0;

  constructor(private clientId: string, private clientSecret: string) {}

  private async obterChave(): Promise<string> {
    if (this.chave && Date.now() - this.chaveObtidaEm < VALIDADE_CHAVE_MS) return this.chave;
    const resp = await fetch(`${BASE}/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId: this.clientId, clientSecret: this.clientSecret }),
    });
    if (!resp.ok) {
      throw new Error(`Falha na autenticação Pluggy (HTTP ${resp.status}): ${await resp.text()}`);
    }
    const { apiKey } = (await resp.json()) as { apiKey: string };
    this.chave = apiKey;
    this.chaveObtidaEm = Date.now();
    return apiKey;
  }

  private async get<T>(caminho: string, tentarDeNovo = true): Promise<T> {
    const resp = await fetch(`${BASE}${caminho}`, {
      headers: { "X-API-KEY": await this.obterChave(), Accept: "application/json" },
    });
    if (resp.status === 401 && tentarDeNovo) {
      this.chave = null; // chave expirou antes do previsto
      return this.get<T>(caminho, false);
    }
    if (!resp.ok) {
      throw new Error(`Pluggy GET ${caminho.split("?")[0]} falhou (HTTP ${resp.status}): ${await resp.text()}`);
    }
    return (await resp.json()) as T;
  }

  item(itemId: string): Promise<Item> {
    return this.get<Item>(`/items/${encodeURIComponent(itemId)}`);
  }

  async contas(itemId: string): Promise<Conta[]> {
    const r = await this.get<{ results: Conta[] }>(
      `/accounts?itemId=${encodeURIComponent(itemId)}&pageSize=500`,
    );
    return r.results;
  }

  /** Lista transações de uma conta, percorrendo todas as páginas (/v2/transactions, paginação por cursor). */
  async transacoes(
    accountId: string,
    filtro: { dateFrom?: string; dateTo?: string; createdAtFrom?: string } = {},
  ): Promise<Transacao[]> {
    const params = new URLSearchParams({ accountId });
    if (filtro.createdAtFrom) params.set("createdAtFrom", filtro.createdAtFrom);
    else if (filtro.dateFrom) params.set("dateFrom", filtro.dateFrom);
    if (filtro.dateTo) params.set("dateTo", filtro.dateTo);

    const todas: Transacao[] = [];
    let caminho: string | null = `/v2/transactions?${params}`;
    for (let pagina = 0; caminho && pagina < 50; pagina++) {
      const r: { results: Transacao[]; next: string | null } = await this.get(caminho);
      todas.push(...r.results);
      caminho = r.next ? `/v2/transactions${r.next.startsWith("?") ? r.next : `?${params}&after=${encodeURIComponent(r.next)}`}` : null;
    }
    return todas;
  }
}

export function nomeConta(c: Conta): string {
  return c.marketingName || c.name || (c.type === "CREDIT" ? "Cartão de crédito" : "Conta");
}
