import { NextResponse } from "next/server";
import { CheckoutError, type CheckoutProblem } from "./checkout";

const messages: Record<CheckoutProblem, [number, string]> = {
  terms_not_accepted: [400, "請先同意預約條款。"],
  invalid_contact: [400, "請填寫姓名、電話及電郵。"],
  invalid_date: [400, "這個日期不可預約。"],
  invalid_time: [400, "這個時段不可預約。"],
  unknown_service: [400, "找不到這個療程或套票。"],
  not_set_up: [503, "系統尚未設定完成。"],
  slot_taken: [409, "這個時段剛被預約，請選擇其他時段。"],
};

export function checkoutErrorResponse(error: unknown): NextResponse {
  if (error instanceof CheckoutError) {
    const [status, message] = messages[error.problem];
    return NextResponse.json({ error: error.problem, message }, { status });
  }
  console.error(error);
  return NextResponse.json({ error: "server_error", message: "系統出現問題，請稍後再試。" }, { status: 500 });
}

export function closedResponse(): NextResponse {
  return NextResponse.json({ error: "booking_closed", message: "暫時未開放網上預約。" }, { status: 503 });
}
