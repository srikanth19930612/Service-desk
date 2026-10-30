import { redirect } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { RequestLayoutForm } from "@/components/request-layout-form";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { recordNumber } from "@/lib/record-number";
import { panelCustomFields, requestLayoutOf } from "@/lib/request-layout-store";
import { resetMyRequestLayoutAction, saveMyRequestLayoutAction } from "./actions";

/** A technician's own request details page layout, while Setup allows it. */
export default async function MyRequestLayoutPage({ searchParams }: PageProps<"/requests/layout">) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/forbidden");
  const { layout, allowPersonal, personal } = await requestLayoutOf(user.id);
  const back = recordNumber(String((await searchParams).back ?? ""));
  const backLink = back ? { href: `/requests/${back}`, label: "Back to the request" } : { href: "/requests", label: "Requests" };
  if (!allowPersonal) {
    return <PageHeader back={backLink} title="Arrange the request page" description="Your organisation sets this page's layout for everyone." />;
  }
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        back={backLink}
        title="Arrange the request page"
        description="Your own order of a request's tabs, the Details tab's blocks and the side panel. Others keep theirs."
        actions={personal ? <ConfirmButton action={resetMyRequestLayoutAction} label="Back to the organisation's layout" variant="secondary" /> : null}
      />
      <RequestLayoutForm layout={layout} action={saveMyRequestLayoutAction} submitLabel="Save my layout" customFields={await panelCustomFields()} />
    </div>
  );
}
