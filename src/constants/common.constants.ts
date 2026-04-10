export const ErrorResponse = {
  type: 'object',
  required: ['status', 'error'],
  properties: {
    status: { type: 'boolean' },
    message: { type: 'string' },
    error: {
      type: 'object',
      properties: {
        code: { type: 'string', nullable: true },
        details: {
          type: ['object', 'array', 'string', 'null'],
        },
      },
    },
  },
} as const;

export const ResponseSchema = {
  200: {
    type: 'object',
    required: ['status', 'message', 'data'],
    properties: {
      status: { type: 'boolean' },
      message: { type: 'string' },
      data: {
        oneOf: [
          { type: 'array', items: { type: 'object', additionalProperties: true } }, // Array of objects
          { type: 'object', additionalProperties: true }, // Single object case
          { type: 'null' }, // Null case
        ],
      },
      metadata: {
        type: 'object',
        additionalProperties: true,
      },
    },
  },
  400: ErrorResponse,
  401: ErrorResponse,
  404: ErrorResponse,
  409: ErrorResponse,
  500: ErrorResponse,
} as const;
