import { isFailure, type ApiFailure } from "./requests";
import { apiError, apiJson } from "./respond";

/** A result of the API's own code as an HTTP answer. */
export function answer(result: ApiFailure | object, okStatus = 200) {
  return isFailure(result) ? apiError(result.status, result.code, result.message, { fields: result.fields }) : apiJson(result, okStatus);
}