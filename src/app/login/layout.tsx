import { AuthFrame } from "@/components/auth-frame";

/** Sign in and its second step, on the ticket every page before the desk shares. */
export default function Layout({ children }: LayoutProps<"/login">) {
  return <AuthFrame>{children}</AuthFrame>;
}
