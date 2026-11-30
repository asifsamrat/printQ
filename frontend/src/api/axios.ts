import axios from "axios";
import { getApiBaseUrl } from "../utils/apiConfig";

const api = axios.create({
  baseURL: getApiBaseUrl(),
});

// Attach the access token to authenticated requests.
// Config contains request information
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("access_token");

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

// Clear stale session state if an authenticated request is rejected with 401 Unauthorized.
api.interceptors.response.use((response) => response, (error) => {
  const status = error?.response?.status;
  const hadAuthHeader = Boolean(error?.config?.headers?.Authorization);

  if (status === 401 && hadAuthHeader) {
    localStorage.removeItem("access_token");
    localStorage.removeItem("user");
    window.dispatchEvent(new CustomEvent("auth:unauthorized"));
  }

  return Promise.reject(error);
}
);

export default api;
