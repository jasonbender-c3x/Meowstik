import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import { AlertCircle, ArrowLeft, CheckCircle2, ExternalLink, Globe, Loader2, Search, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface DomainSearchResult {
  domain: string;
  rdap: {
    status: "found" | "not_found" | "error";
    registrar: string | null;
    expirationDate: string | null;
  };
  availability: {
    status: "checked" | "not_found" | "unconfigured" | "error";
    available: boolean | null;
    definitive: boolean | null;
    price: { currencyCode: string; value: number } | null;
  };
  valuation: {
    status: "checked" | "not_found" | "unconfigured" | "error";
    estimatedValue: { currencyCode: string; value: number } | null;
    suggestedListPrice: { currencyCode: string; value: number } | null;
  };
  suggestions: {
    status: "checked" | "not_found" | "unconfigured" | "error";
    items: Array<{
      domain: string;
      available: true;
      price: { currencyCode: string; value: number } | null;
      renewalPrice: { currencyCode: string; value: number } | null;
    }>;
  };
}

function formatMoney(money: { currencyCode: string; value: number } | null, minorUnits = false): string {
  if (!money) return "Not available";
  try {
    const formatter = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: money.currencyCode,
    });
    const decimalPlaces = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    return formatter.format(minorUnits ? money.value / (10 ** decimalPlaces) : money.value);
  } catch {
    return String(money.value);
  }
}

function formatDate(value: string | null): string {
  if (!value) return "Not listed";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not listed" : date.toLocaleDateString();
}

export default function DomainsPage() {
  const [domain, setDomain] = useState("");
  const [result, setResult] = useState<DomainSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch("/api/domains/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Domain search failed.");
      setResult(data as DomainSearchResult);
      setDomain(data.domain);
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : "Domain search failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <Link href="/">
          <Button variant="ghost" className="gap-2 px-0">
            <ArrowLeft className="h-4 w-4" />
            Back to chat
          </Button>
        </Link>

        <header className="space-y-2">
          <div className="flex items-center gap-3">
            <Globe className="h-7 w-7 text-primary" />
            <h1 className="text-3xl font-semibold">Domain Search</h1>
          </div>
          <p className="text-muted-foreground">
            Check registration details, explore available alternatives, and review resale estimates.
          </p>
        </header>

        <Card>
          <CardContent className="pt-6">
            <form onSubmit={search} className="flex flex-col gap-3 sm:flex-row">
              <Input
                aria-label="Domain name"
                autoComplete="url"
                placeholder="example.com"
                value={domain}
                onChange={(event) => setDomain(event.target.value)}
                maxLength={253}
                required
              />
              <Button type="submit" disabled={loading || !domain.trim()} className="gap-2 sm:min-w-36">
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                Search domains
              </Button>
            </form>
          </CardContent>
        </Card>

        {error && (
          <Card className="border-destructive/50">
            <CardContent className="flex items-center gap-2 pt-6 text-destructive">
              <AlertCircle className="h-4 w-4" />
              {error}
            </CardContent>
          </Card>
        )}

        {loading && (
          <div className="flex items-center justify-center gap-2 py-12 text-muted-foreground" role="status">
            <Loader2 className="h-5 w-5 animate-spin" />
            Looking up {domain.trim()}…
          </div>
        )}

        {result && !loading && (
          <section aria-live="polite" className="space-y-6">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-2xl">{result.domain}</CardTitle>
                    <CardDescription>Registration and availability status</CardDescription>
                  </div>
                  {result.availability.status === "checked" && result.availability.available !== null ? (
                    <Badge variant={result.availability.available ? "default" : "secondary"} className="gap-1">
                      {result.availability.available
                        ? <CheckCircle2 className="h-3.5 w-3.5" />
                        : <XCircle className="h-3.5 w-3.5" />}
                      {result.availability.available ? "Available to register" : "Already registered"}
                    </Badge>
                  ) : (
                    <Badge variant="outline">Availability not checked</Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-sm text-muted-foreground">Registrar</p>
                  <p className="font-medium">{result.rdap.registrar || "Not listed by RDAP"}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Registry expiry / renewal date</p>
                  <p className="font-medium">{formatDate(result.rdap.expirationDate)}</p>
                </div>
                {result.availability.price && (
                  <div>
                    <p className="text-sm text-muted-foreground">Indicative registration price</p>
                    <p className="font-medium">{formatMoney(result.availability.price, true)}</p>
                  </div>
                )}
                {result.availability.definitive === false && (
                  <p className="text-sm text-muted-foreground sm:col-span-2">
                    Availability is indicative; confirm with the registrar before purchase.
                  </p>
                )}
              </CardContent>
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Aftermarket value</CardTitle>
                  <CardDescription>GoDaddy valuation, when configured and available</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {result.valuation.status === "checked" ? (
                    <>
                      <div>
                        <p className="text-sm text-muted-foreground">Estimated value</p>
                        <p className="text-xl font-semibold">{formatMoney(result.valuation.estimatedValue)}</p>
                      </div>
                      <div>
                        <p className="text-sm text-muted-foreground">Suggested Afternic list price</p>
                        <p className="font-medium">{formatMoney(result.valuation.suggestedListPrice)}</p>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        These are valuation estimates, not a live seller asking price or guaranteed Buy Now offer.
                      </p>
                    </>
                  ) : result.valuation.status === "unconfigured" ? (
                    <p className="text-sm text-muted-foreground">
                      Configure a GoDaddy API token in{" "}
                      <Link href="/environment" className="text-primary underline-offset-4 hover:underline">
                        Environment
                      </Link>{" "}
                      to enable domain valuations.
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">Valuation is unavailable for this lookup.</p>
                  )}
                  <div className="flex flex-wrap gap-3">
                    <a
                      className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
                      href={`https://www.godaddy.com/domain-broker?domain=${encodeURIComponent(result.domain)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Contact a domain broker <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
                      href={`https://www.afternic.com/domain/${encodeURIComponent(result.domain)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Check Afternic <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Available alternatives</CardTitle>
                  <CardDescription>Suggested domains with current indicative prices</CardDescription>
                </CardHeader>
                <CardContent>
                  {result.suggestions.status === "checked" && result.suggestions.items.length > 0 ? (
                    <ul className="divide-y">
                      {result.suggestions.items.map((suggestion) => (
                        <li key={suggestion.domain} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                          <div>
                            <p className="font-medium">{suggestion.domain}</p>
                            <p className="text-xs text-muted-foreground">
                              Available · renewal {formatMoney(suggestion.renewalPrice, true)}
                            </p>
                          </div>
                          <a
                            className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
                            href={`https://www.godaddy.com/domainsearch/find?domainToCheck=${encodeURIComponent(suggestion.domain)}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {formatMoney(suggestion.price, true)}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : result.suggestions.status === "unconfigured" ? (
                    <p className="text-sm text-muted-foreground">
                      Configure a GoDaddy API token in{" "}
                      <Link href="/environment" className="text-primary underline-offset-4 hover:underline">
                        Environment
                      </Link>{" "}
                      to find available alternatives.
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">No alternatives were returned for this search.</p>
                  )}
                  <p className="mt-4 text-xs text-muted-foreground">
                    Alternative availability and prices are indicative and may change before checkout.
                  </p>
                </CardContent>
              </Card>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
