import { FLEET_ERROR_MAP, GATEWAY_MAJOR_HEADER } from '@atcx/contract';
import { CONTRACT_MAJOR } from '@atcx/contract/light';
import { COMMON_ERROR_STATUS_MAP, ORPCError } from '@orpc/server';
import type { RPCHandlerOptions } from '@orpc/server/fetch';

interface VersionContext {
  readonly isMajorMatching: boolean;
}

// Builds what the stand-in's RPC handler shares with atc's gateway across every procedure: the HTTP
// status of each atc code, and the refusal of a caller of another major version.
export function buildAtcRPCOptions<T extends VersionContext>(): RPCHandlerOptions<T> {
  return {
    errorStatusMap: {
      ...COMMON_ERROR_STATUS_MAP,
      ...Object.fromEntries(Object.keys(FLEET_ERROR_MAP).map((code) => [code, 500])),
    },
    clientInterceptors: [
      (call) => {
        if (!call.context.isMajorMatching) {
          throw new ORPCError('protocol_mismatch', {
            message: `this gateway serves contract major ${CONTRACT_MAJOR}; send it as ${GATEWAY_MAJOR_HEADER}`,
            data: { gatewayMajor: CONTRACT_MAJOR },
          });
        }

        return call.next();
      },
    ],
  };
}

// Answers whether a request's version header names the major version the gateway serves.
export function isAtcMajor(header: string | null): boolean {
  return header !== null && /^\d+$/u.test(header) && Number(header) === CONTRACT_MAJOR;
}
