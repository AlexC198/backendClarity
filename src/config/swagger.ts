import path from 'path';
import swaggerJsdoc from 'swagger-jsdoc';

const options: swaggerJsdoc.Options = {
	definition: {
		openapi: '3.0.3',
		info: {
			title: 'Clarity API',
			version: '1.0.0',
			description: 'Express backend for the Clarity consulting marketplace',
		},
		servers: [
			{
				url: process.env.BASE_URL ?? 'http://localhost:4000',
				description: 'API server',
			},
		],
	},
	apis: [
		path.join(__dirname, '../routes/**/*.ts'),
		path.join(__dirname, '../controllers/**/*.ts'),
	],
};

export const swaggerSpec = swaggerJsdoc(options);