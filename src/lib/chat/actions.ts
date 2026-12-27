"use server";

// Phase 345: live chat's actions, for the portal (start, send, end) and the console (online,
// accept, send, end, to a request). Each checks who may act in lib/chat/service.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { acceptChat, ChatError, chatToExistingRequest, chatToRequest, endChat, postChatMessage, setChatOnline, startChat } from "@/lib/chat/service";
import type { FormState } from "@/lib/form";
import { requestRef } from "@/lib/requests/refs";
import { RequestError } from "@/lib/requests/service";

function asState(err: unknown): FormState {
  if (err instanceof ChatError || err instanceof RequestError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

export async function startChatAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const n = Number(formData.get("requestNumber") || 0);
  try {
    await startChat(user, { topic: String(formData.get("topic") ?? ""), groupId: String(formData.get("groupId") ?? "") || null, requestNumber: Number.isSafeInteger(n) && n > 0 ? n : null });
  } catch (err) {
    return asState(err);
  }
  revalidatePath("/portal/chat");
  redirect("/portal/chat");
}

/** Sends one message, with its files (Phase 347); the panel polls the result in. */
export async function sendChatMessage(chatId: string, formData: FormData): Promise<{ error?: string } | undefined> {
  const user = await requireUser();
  const files = formData.getAll("files").filter((f): f is File => f instanceof File);
  try {
    await postChatMessage(user, chatId, String(formData.get("text") ?? ""), files);
  } catch (err) {
    if (err instanceof ChatError) return { error: err.message };
    throw err;
  }
}

export async function endChatAction(chatId: string): Promise<FormState> {
  const user = await requireUser();
  try {
    await endChat(user, chatId);
  } catch (err) {
    return asState(err);
  }
  revalidatePath("/portal/chat");
  revalidatePath("/chats", "layout");
  return { ok: true };
}

export async function setOnlineAction(online: boolean): Promise<FormState> {
  const user = await requireUser();
  try {
    await setChatOnline(user, online);
  } catch (err) {
    return asState(err);
  }
  revalidatePath("/chats", "layout");
  return { ok: true };
}

export async function acceptChatAction(chatId: string): Promise<FormState> {
  const user = await requireUser();
  try {
    await acceptChat(user, chatId);
  } catch (err) {
    return asState(err);
  }
  redirect(`/chats/${chatId}`);
}

export async function chatToRequestAction(chatId: string): Promise<FormState> {
  const user = await requireUser();
  let number: number;
  try {
    number = (await chatToRequest(user, chatId)).number;
  } catch (err) {
    return asState(err);
  }
  revalidatePath(`/chats/${chatId}`);
  return { ok: true, message: `Raised request ${await requestRef(number)}.` };
}

export async function chatToExistingAction(chatId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const number = Number(formData.get("number") || 0);
  if (!Number.isSafeInteger(number) || number < 1) return { fieldErrors: { number: ["Enter a request number."] } };
  try {
    await chatToExistingRequest(user, chatId, number);
  } catch (err) {
    return asState(err);
  }
  revalidatePath(`/chats/${chatId}`);
  return { ok: true, message: `Added to request ${await requestRef(number)}.` };
}
