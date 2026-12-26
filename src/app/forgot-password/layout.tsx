import { AuthFrame } from "@/components/auth-frame";

/** The request for a reset link, on the ticket every page before the desk shares. */
export default function Layout({ children }: LayoutProps<"/forgot-password">) {
  return <AuthFrame>{children}</AuthFrame>;
}
