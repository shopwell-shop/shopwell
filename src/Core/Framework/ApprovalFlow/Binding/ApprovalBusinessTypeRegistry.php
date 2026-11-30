<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Binding;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @final
 */
#[Package('framework')]
class ApprovalBusinessTypeRegistry
{
    /**
     * @var array<string, ApprovalBusinessTypeSpecification>|null
     */
    private ?array $types = null;

    /**
     * @internal
     *
     * @param iterable<ApprovalBusinessTypeLoader> $loaders
     * @param iterable<ApprovalBusinessTypeProvider> $providers
     */
    public function __construct(private readonly iterable $loaders, private readonly iterable $providers = [])
    {
    }

    /**
     * @return array<string, ApprovalBusinessTypeSpecification>
     */
    public function all(): array
    {
        $types = $this->registeredTypes();
        foreach ($this->providers as $provider) {
            foreach ($provider->load() as $specification) {
                $this->add($types, $specification);
            }
        }

        return $types;
    }

    public function get(string $type, string $version): ApprovalBusinessTypeSpecification
    {
        return $this->find($type, $version) ?? throw ApprovalFlowException::businessTypeNotFound($type, $version);
    }

    public function find(string $type, string $version): ?ApprovalBusinessTypeSpecification
    {
        $types = $this->registeredTypes();
        foreach ($this->providers as $provider) {
            $specification = $provider->findType($type, $version);
            if ($specification !== null) {
                $this->add($types, $specification);
            }
        }

        return $types[$type . '@' . $version] ?? null;
    }

    /**
     * @return array<string, ApprovalBusinessTypeSpecification>
     */
    private function registeredTypes(): array
    {
        if ($this->types !== null) {
            return $this->types;
        }
        $types = [];
        foreach ($this->loaders as $loader) {
            foreach ($loader->load() as $specification) {
                $this->add($types, $specification);
            }
        }

        // A later loader failure must not leave earlier declarations visible.
        $this->types = $types;

        return $types;
    }

    /**
     * @param array<string, ApprovalBusinessTypeSpecification> $types
     */
    private function add(array &$types, ApprovalBusinessTypeSpecification $specification): void
    {
        $key = $specification->type . '@' . $specification->version;
        if (isset($types[$key])) {
            throw ApprovalFlowException::duplicateBusinessType($specification->type, $specification->version, $types[$key]->source, $specification->source);
        }
        $types[$key] = $specification;
    }
}
