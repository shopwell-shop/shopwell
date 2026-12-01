<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Copy;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphJsonDecoder;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphJsonException;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphSchemaValidator;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Registry\NodeTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Node\Compilation\NodeCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\ApprovalFieldConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeConfiguration;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
class CopyNodeCompiler implements NodeCompiler
{
    public function __construct(
        private readonly NodeTypeRegistry $nodeTypes,
        private readonly GraphJsonDecoder $jsonDecoder,
        private readonly GraphSchemaValidator $schemas,
    ) {
    }

    public function getTypes(): array
    {
        return [CopyNodeConfiguration::TYPE => [CopyNodeConfiguration::VERSION]];
    }

    public function compile(string $type, string $version, string $configurationJson): NodeConfiguration
    {
        try {
            $configuration = $this->jsonDecoder->decode($configurationJson);
        } catch (GraphJsonException $exception) {
            $violation = $exception->violation;
            throw ApprovalFlowException::invalidNodeConfiguration($type, $version, $violation->path, $violation->message, $exception);
        }
        $specification = $this->nodeTypes->get($type, $version);
        $violations = $this->schemas->validate($configuration, $specification->configurationSchema);
        if ($violations !== []) {
            $violation = $violations[0];
            throw ApprovalFlowException::invalidNodeConfiguration($type, $version, $violation->path, $violation->message);
        }

        /** @var object{recipientIds: non-empty-list<string>, fields: list<object{field: string, access: 'hidden'|'readOnly'}>} $configuration */
        return $this->configuration($configuration->recipientIds, $configuration->fields);
    }

    /**
     * @param non-empty-list<string> $recipientIds
     * @param list<object{field: string, access: 'hidden'|'readOnly'}> $rules
     */
    private function configuration(array $recipientIds, array $rules): CopyNodeConfiguration
    {
        $fields = [];
        foreach ($rules as $index => $rule) {
            if (isset($fields[$rule->field])) {
                throw ApprovalFlowException::invalidNodeConfiguration(CopyNodeConfiguration::TYPE, CopyNodeConfiguration::VERSION, '/fields/' . $index . '/field', 'A field may have only one access rule.');
            }
            $fields[$rule->field] = new ApprovalFieldConfiguration($rule->field, $rule->access, false);
        }

        return new CopyNodeConfiguration($recipientIds, array_values($fields));
    }
}
