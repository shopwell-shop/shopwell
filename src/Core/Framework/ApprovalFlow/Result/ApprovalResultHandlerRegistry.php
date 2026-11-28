<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Result;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
class ApprovalResultHandlerRegistry
{
    /**
     * @var array<string, ApprovalResultHandler>|null
     */
    private ?array $handlers = null;

    /**
     * @param iterable<ApprovalResultHandler> $registeredHandlers
     * @param iterable<ApprovalResultHandlerProvider> $providers
     */
    public function __construct(private readonly iterable $registeredHandlers, private readonly iterable $providers = [])
    {
    }

    public function get(string $type, string $version): ApprovalResultHandler
    {
        if ($this->handlers === null) {
            $this->handlers = $this->load();
        }

        $handler = $this->handlers[$type . '@' . $version] ?? null;
        foreach ($this->providers as $provider) {
            $candidate = $provider->findHandler($type, $version);
            if ($candidate === null) {
                continue;
            }
            if ($handler !== null) {
                throw ApprovalFlowException::duplicateResultHandler($type, $version, $handler::class, $candidate::class);
            }
            $handler = $candidate;
        }

        return $handler ?? throw ApprovalFlowException::resultHandlerNotFound($type, $version);
    }

    /**
     * @return array<string, ApprovalResultHandler>
     */
    private function load(): array
    {
        $handlers = [];
        foreach ($this->registeredHandlers as $handler) {
            $type = $handler->getType();
            $version = $handler->getVersion();
            $identity = $type . '@' . $version;
            if (isset($handlers[$identity])) {
                throw ApprovalFlowException::duplicateResultHandler($type, $version, $handlers[$identity]::class, $handler::class);
            }
            $handlers[$identity] = $handler;
        }

        return $handlers;
    }
}
