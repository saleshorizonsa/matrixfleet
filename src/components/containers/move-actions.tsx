"use client";
import * as React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Ban, Loader2, Pencil, Receipt } from "lucide-react";
import { cancelMove, invoiceMove } from "@/app/app/containers/actions";
import { Button, buttonClass } from "@/components/ui";
import { ConfirmButton } from "@/components/app/client";

export function MoveActions({ id, invoiceId, cancelled, canEdit }: { id: string; invoiceId: string | null; cancelled: boolean; canEdit: boolean }) {
  const t = useTranslations("containers.detail");
  const [pending, start] = React.useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {canEdit && !cancelled && (
        <Link href={`/app/containers/${id}/edit`} className={buttonClass("secondary", "md")}>
          <Pencil className="h-4 w-4" /> {t("edit")}
        </Link>
      )}
      {invoiceId ? (
        <Link href={`/app/invoices/${invoiceId}`} className={buttonClass("secondary", "md")}>
          <Receipt className="h-4 w-4" /> {t("viewInvoice")}
        </Link>
      ) : (
        !cancelled && (
          <Button variant="lime" disabled={pending} onClick={() => start(() => invoiceMove(id))}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />} {t("invoice")}
          </Button>
        )
      )}
      {canEdit && !cancelled && (
        <ConfirmButton action={() => cancelMove(id)} message={t("cancelConfirm")} variant="ghost" size="md" className="text-rose-600 hover:bg-rose-50 hover:text-rose-700">
          <Ban className="h-4 w-4" /> {t("cancel")}
        </ConfirmButton>
      )}
    </div>
  );
}
