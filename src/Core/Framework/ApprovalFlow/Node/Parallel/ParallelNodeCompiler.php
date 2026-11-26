<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Parallel;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphJsonDecoder;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphJsonException;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphSchemaValidator;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Registry\NodeTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Node\Compilation\NodeCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeConfiguration;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
class ParallelNodeCompiler implements NodeCompiler
{
    public function __construct(
        private readonly NodeTypeRegistry $nodeTypes,
        private readonly GraphJsonDecoder $jsonDecoder,
        private readonly GraphSchemaValidator $schemas,
    ) {
    }

    public function getTypes(): array
    {
        return [
            ParallelSplitConfiguration::TYPE => [ParallelSplitConfiguration::VERSION],
            ParallelJoinConfiguration::TYPE => [ParallelJoinConfiguration::VERSION],
        ];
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
        if ($type === ParallelJoinConfiguration::TYPE) {
            return new ParallelJoinConfiguration();
        }

        /** @var object{joinNodeId: string}&\stdClass $configuration */
        return new ParallelSplitConfiguration($configuration->joinNodeId);
    }
}
