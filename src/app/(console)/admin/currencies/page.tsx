import { Star } from "lucide-react";
import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Field, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { currencyName, defaultSymbol, isoCurrencies } from "@/lib/currencies";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { deleteCurrencyAction, saveCurrencyAction } from "./actions";

export default async function CurrenciesPage() {
  await requireAdmin("admin.organization");
  const [{ currency: base }, list] = await Promise.all([getSetting("operations"), db.currency.findMany({ orderBy: { code: "asc" } })]);
  const listed = new Set([base, ...list.map((c) => c.code)]);
  const choices = isoCurrencies()
    .filter((c) => !listed.has(c.code))
    .map((c) => ({ value: c.code, label: `${c.name} (${c.code})` }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return (
    <div className="space-y-6">
      <PageHeader
        title="Currencies"
        description={`Currencies purchase orders can be raised in, besides the base currency. The exchange rate is how many units of the currency one ${base} buys; approval limits convert with it.`}
      />
      <p className="text-sm text-slate-600">
        The base currency is set under{" "}
        <Link href="/admin/operations-settings" className="text-indigo-700 hover:underline">
          Contract, purchase and project settings
        </Link>
        . Update the rates after changing it.
      </p>
      <Table head={["Currency name", "Currency symbol", "Currency code", "Exchange rate", ""]}>
        <tr>
          <Td>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-label="Base currency" />
              {currencyName(base)}
            </span>
          </Td>
          <Td>{defaultSymbol(base)}</Td>
          <Td>{base}</Td>
          <Td className="tabular-nums">1</Td>
          <Td className="text-xs text-slate-500">Base currency</Td>
        </tr>
        {list.map((c) => (
          <tr key={c.id} data-currency={c.code}>
            <Td>{c.name}</Td>
            <Td>{c.symbol}</Td>
            <Td>{c.code}</Td>
            <Td>
              {/* "Configure exchange rate", in place. */}
              <ActionForm action={saveCurrencyAction.bind(null, c.id)} submitLabel="Save rate" className="flex flex-wrap items-start gap-2">
                <input type="hidden" name="code" value={c.code} />
                <input type="hidden" name="symbol" value={c.symbol} />
                <Input name="exchangeRate" type="number" step="any" min="0" defaultValue={String(c.exchangeRate)} aria-label={`Exchange rate of ${c.code}`} className="w-32" />
                <FieldError name="exchangeRate" />
              </ActionForm>
            </Td>
            <Td className="text-right">
              <ConfirmButton
                action={deleteCurrencyAction.bind(null, c.id)}
                label="Delete"
                variant="ghost"
                confirm={`Delete ${c.code}? Orders already in it keep it, but their totals no longer convert.`}
              />
            </Td>
          </tr>
        ))}
      </Table>
      <Card className="max-w-2xl p-4">
        <h2 className="mb-3 font-semibold">New currency</h2>
        <ActionForm action={saveCurrencyAction.bind(null, null)} submitLabel="Add currency" className="grid gap-3 sm:grid-cols-3">
          <Field label="Currency" name="code" id="currency-code">
            <Select id="currency-code" name="code" options={choices} placeholder="— Choose —" />
            <FieldError name="code" />
          </Field>
          <Field label="Symbol" name="symbol" id="currency-symbol" hint="Empty: the usual one.">
            <Input id="currency-symbol" name="symbol" maxLength={8} />
            <FieldError name="symbol" />
          </Field>
          <Field label={`Exchange rate (per 1 ${base})`} name="exchangeRate" id="currency-rate">
            <Input id="currency-rate" name="exchangeRate" type="number" step="any" min="0" />
            <FieldError name="exchangeRate" />
          </Field>
        </ActionForm>
      </Card>
    </div>
  );
}
