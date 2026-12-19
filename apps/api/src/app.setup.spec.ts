import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { configureApp, setupSwagger } from './app.setup';

jest.mock('@nestjs/swagger', () => ({
  DocumentBuilder: jest.fn().mockImplementation(() => ({
    setTitle: jest.fn().mockReturnThis(),
    setDescription: jest.fn().mockReturnThis(),
    setVersion: jest.fn().mockReturnThis(),
    addBearerAuth: jest.fn().mockReturnThis(),
    build: jest.fn().mockReturnValue({ info: { title: 'test' } }),
  })),
  SwaggerModule: {
    createDocument: jest.fn().mockReturnValue({ openapi: '3.0.0' }),
    setup: jest.fn(),
  },
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { SwaggerModule } = require('@nestjs/swagger');

describe('app.setup', () => {
  describe('configureApp', () => {
    let app: any;

    beforeEach(() => {
      app = {
        enableCors: jest.fn(),
        useGlobalPipes: jest.fn(),
        useGlobalFilters: jest.fn(),
        useWebSocketAdapter: jest.fn(),
        setGlobalPrefix: jest.fn(),
        use: jest.fn(),
      };
    });

    it('enables CORS', () => {
      configureApp(app);

      expect(app.enableCors).toHaveBeenCalled();
    });

    it('registers a global ValidationPipe', () => {
      configureApp(app);

      expect(app.useGlobalPipes).toHaveBeenCalled();
      const pipes = app.useGlobalPipes.mock.calls[0];
      expect(pipes.length).toBeGreaterThan(0);
      expect(pipes[0]).toBeInstanceOf(Object);
    });

    it('registers the AllExceptionsFilter', () => {
      configureApp(app);

      expect(app.useGlobalFilters).toHaveBeenCalled();
      const filters = app.useGlobalFilters.mock.calls[0];
      expect(filters.some((f: unknown) => f instanceof AllExceptionsFilter)).toBe(true);
    });

    it('sets a WebSocket adapter', () => {
      configureApp(app);

      expect(app.useWebSocketAdapter).toHaveBeenCalled();
      expect(app.useWebSocketAdapter.mock.calls[0][0]).toBeDefined();
    });

    it("sets the global prefix to 'v1' with documented exclusions", () => {
      configureApp(app);

      expect(app.setGlobalPrefix).toHaveBeenCalledWith(
        'v1',
        expect.objectContaining({ exclude: expect.any(Array) }),
      );
    });

    it('registers compression middleware', () => {
      configureApp(app);

      expect(app.use).toHaveBeenCalled();
    });
  });

  describe('setupSwagger', () => {
    let app: any;

    beforeEach(() => {
      jest.clearAllMocks();
      app = {};
    });

    it('creates the Swagger document', () => {
      setupSwagger(app);

      expect(SwaggerModule.createDocument).toHaveBeenCalledWith(app, expect.anything());
    });

    it("mounts the 'docs' UI and 'docs-json' document", () => {
      setupSwagger(app);

      expect(SwaggerModule.setup).toHaveBeenCalledWith(
        'docs',
        app,
        expect.anything(),
        expect.objectContaining({ jsonDocumentUrl: 'docs-json' }),
      );
    });
  });
});