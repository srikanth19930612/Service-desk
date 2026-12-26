import { AuthFrame } from "@/components/auth-frame";

/** The new password, on the ticket every page before the desk shares. */
export default function Layout({ children }: LayoutProps<"/reset-password">) {
  return <AuthFrame>{children}</AuthFrame>;
}
